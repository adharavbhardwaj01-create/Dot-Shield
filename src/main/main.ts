import {
  app, BrowserWindow, Tray, Menu, screen, ipcMain, session, protocol, net,
  powerMonitor, globalShortcut, shell, nativeImage, nativeTheme
} from 'electron';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { Engine } from '../core/engine';
import { SENS, sceneFor } from '../core/types';
import type { Observation, Settings, Tuning, Verdict } from '../core/types';
import type { CameraState, SensorReady, UiAction, UiState } from '../core/api';
import { OverlayManager } from './overlay';
import { loadSettings, saveSettings, sanitize } from './settings';
import { renderTrayBitmap } from './tray-icon';

const DIST = __dirname;
const ORIGIN = 'app://local';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }
]);

let settings: Settings;
let settingsFile = '';
let engine: Engine;
let overlay: OverlayManager;
let sensor: BrowserWindow | null = null;
let tray: Tray | null = null;
let popover: BrowserWindow | null = null;
let popoverClosedAt = 0;
let popoverGeom: { x: number; bottom: boolean; area: Electron.Rectangle } | null = null;
let uiTimer: NodeJS.Timeout | null = null;
let tickTimer: NodeJS.Timeout | null = null;
let camera: CameraState = 'idle';
let virtualCam = false;
let lightTaskbar = false;
let lastTuningKey = '';
let currentFps = 0;
let suspended = false;

const now = () => Date.now();

// ---------------------------------------------------------------- hardening

function serveApp(): void {
  protocol.handle('app', req => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'ui.html';
    const file = path.resolve(DIST, rel);
    if (file !== DIST && !file.startsWith(DIST + path.sep)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

/** No network, ever: anything that is not our own scheme (or an in-memory data/blob URL) is cancelled. */
function lockdown(ses: Electron.Session): void {
  ses.webRequest.onBeforeRequest((d, cb) => {
    const ok = /^(app|data|blob|devtools|file):/.test(d.url);
    cb({ cancel: !ok });
  });
  ses.setPermissionRequestHandler((_wc, permission, cb, details) => {
    cb(permission === 'media' && details.requestingUrl.startsWith(`${ORIGIN}/sensor.html`));
  });
  ses.setPermissionCheckHandler((_wc, permission, origin) => permission === 'media' && origin.startsWith(ORIGIN));
  app.on('web-contents-created', (_e, wc) => {
    wc.on('will-navigate', e => e.preventDefault());
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}

// ---------------------------------------------------------------- sensor

function createSensor(): void {
  sensor = new BrowserWindow({
    show: false, width: 320, height: 240,
    webPreferences: {
      preload: path.join(DIST, 'preload.js'),
      sandbox: true, contextIsolation: true,
      backgroundThrottling: false     // a hidden window must keep its timers and camera running
    }
  });
  void sensor.loadURL(`${ORIGIN}/sensor.html`);
  sensor.webContents.on('render-process-gone', onSensorDied);
  sensor.on('unresponsive', onSensorDied);
}

function onSensorDied(): void {
  // Blind sensor = protect. Rebuild it and start again.
  if (suspended) return;
  if (engine.isArmed) applyVerdict(engine.fault(now()));
  camera = 'idle';
  const old = sensor;
  sensor = null;
  if (old && !old.isDestroyed()) old.destroy();
  setTimeout(() => { createSensor(); startProtection(); }, 1000);
}

function fromSensor(e: Electron.IpcMainEvent): boolean {
  return sensor !== null && !sensor.isDestroyed() && e.sender === sensor.webContents;
}

function startProtection(): void {
  if (!settings.enabled || suspended || camera === 'starting' || camera === 'running' || !sensor) return;
  camera = 'starting';
  applyVerdict(engine.arm(now()));       // shield first; reveal only after we have seen you
  sensor.webContents.send('sensor:start');
}

function stopProtection(): void {
  if (sensor && !sensor.isDestroyed()) sensor.webContents.send('sensor:stop');
  if (camera !== 'denied' && camera !== 'missing' && camera !== 'busy' && camera !== 'model') camera = 'idle';
  lastTuningKey = '';
  applyVerdict(engine.disarm(), false);
}

function onReady(r: SensorReady): void {
  if (r.ok) {
    camera = 'running';
    virtualCam = !!r.virtual;
    engine.beat(now());
    pushTuning(true);
  } else {
    // Never shield without a working camera: that would be an unrecoverable black screen.
    camera = (r.reason ?? 'error') as CameraState;
    applyVerdict(engine.disarm(), false);
  }
  updateTray();
}

function pushTuning(force = false): void {
  if (!sensor || sensor.isDestroyed() || camera !== 'running') return;
  const t: Tuning = engine.tuning(now());
  const key = `${t.fps}|${t.alwaysDetect}|${t.maxGapMs}`;
  if (force || key !== lastTuningKey) {
    lastTuningKey = key;
    currentFps = t.fps;
    sensor.webContents.send('sensor:tuning', t);
  }
}

// ---------------------------------------------------------------- verdicts

function applyVerdict(v: Verdict, animated = true): void {
  if (v.shielded) overlay.setScene(sceneFor(v.reason, settings.overlayMessages));
  if (v.shielded && !overlay.isShown) overlay.show();
  else if (!v.shielded && overlay.isShown) overlay.hide(animated);
  if (v.changed) updateTray();
  if (v.lockNow) execFile('rundll32.exe', ['user32.dll,LockWorkStation'], () => undefined);
}

function onObs(o: Observation): void {
  if (camera !== 'running') return;
  applyVerdict(engine.ingest(o, now()));
  pushTuning();
}

function tick(): void {
  if (camera === 'starting') engine.beat(now());     // model load / camera warm-up is not a stall
  if (camera === 'running' || camera === 'starting') {
    applyVerdict(engine.tick(now()));
    pushTuning();
  }
}

// ---------------------------------------------------------------- UI state

function word(): string {
  if (!settings.enabled || camera !== 'running') return 'OFF';
  if (engine.isPaused) return 'PAUSED';
  return engine.isShielded ? 'SHIELD' : 'VISIBLE';
}

function subtitle(): string {
  switch (camera) {
    case 'denied': return 'CAMERA ACCESS OFF. ALLOW IT IN WINDOWS PRIVACY SETTINGS.';
    case 'missing': return 'NO CAMERA FOUND';
    case 'busy': return 'CAMERA IS IN USE BY ANOTHER APP';
    case 'model': return 'FACE MODEL MISSING. RUN: NPM RUN FETCH-MODEL';
    case 'error': return 'CAMERA ERROR';
    case 'starting': return 'STARTING CAMERA';
    case 'idle': return settings.enabled ? 'SLEEPING' : 'PROTECTION OFF';
    case 'running': return engine.reasonLabel;
  }
}

function snapshot(): UiState {
  const t = engine.telemetry(now());
  const lim = SENS[settings.sensitivity];
  return {
    settings, camera, shielded: engine.isShielded, paused: engine.isPaused, reason: engine.currentReason,
    word: word(), subtitle: subtitle(), yawDev: t.yawDev, pitchDev: t.pitchDev, gazeDev: t.gazeDev,
    tier: t.tier.toUpperCase(), fps: currentFps, virtualCam, limitDeg: lim.headDeg, gazeLimit: lim.gaze
  };
}

function engineCfg(s: Settings) {
  return { sensitivity: s.sensitivity, watchViewers: s.watchViewers, lockAfterSec: s.lockAfterMin * 60 };
}

function applySettings(patch: Partial<Settings>): void {
  const before = settings;
  settings = { ...settings, ...patch };
  saveSettings(settingsFile, settings);
  engine.configure(engineCfg(settings));
  if (settings.openAtLogin !== before.openAtLogin) app.setLoginItemSettings({ openAtLogin: settings.openAtLogin });
  if (settings.overlayMessages !== before.overlayMessages && engine.isShielded) {
    overlay.setScene(sceneFor(engine.currentReason, settings.overlayMessages));
  }
  if (settings.enabled !== before.enabled) { if (settings.enabled) startProtection(); else stopProtection(); }
  updateTray();
}

// ---------------------------------------------------------------- tray + popover

function updateTray(): void {
  if (!tray) return;
  const fg: [number, number, number] = lightTaskbar ? [32, 32, 32] : [255, 255, 255];
  const bmp = renderTrayBitmap(32, { fg, centerRed: engine.isShielded });
  tray.setImage(nativeImage.createFromBitmap(bmp, { width: 32, height: 32, scaleFactor: 2 }));
  tray.setToolTip(`DotShield: ${word()}`);
}

function readTaskbarTheme(): void {
  if (process.platform !== 'win32') return;
  execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', '/v', 'SystemUsesLightTheme'],
    (_err, out) => {
      lightTaskbar = /0x1\b/.test(out ?? '');
      updateTray();
    });
}

function togglePopover(): void {
  if (popover && !popover.isDestroyed()) { popover.close(); return; }
  if (now() - popoverClosedAt < 250) return;     // the blur that just closed it was this same click
  const tb = tray?.getBounds() ?? { x: 0, y: 0, width: 0, height: 0 };
  const d = screen.getDisplayNearestPoint({ x: tb.x, y: tb.y });
  const W = 320;
  const x = Math.round(Math.min(Math.max(tb.x + tb.width / 2 - W / 2, d.workArea.x + 8), d.workArea.x + d.workArea.width - W - 8));
  const bottom = tb.y > d.workArea.y + d.workArea.height / 2;
  popoverGeom = { x, bottom, area: d.workArea };
  const H = Math.min(600, d.workArea.height - 16);
  const y = bottom ? d.workArea.y + d.workArea.height - H - 8 : d.workArea.y + 8;

  popover = new BrowserWindow({
    x, y, width: W, height: H, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true, show: false,
    backgroundColor: '#000000', hasShadow: true,
    webPreferences: { preload: path.join(DIST, 'preload.js'), sandbox: true, contextIsolation: true }
  });
  void popover.loadURL(`${ORIGIN}/ui.html`);
  // Shown after the UI reports its real height (see ui:resize); this is only the fallback.
  popover.once('ready-to-show', () => setTimeout(() => { if (popover && !popover.isDestroyed() && !popover.isVisible()) popover.show(); }, 400));
  popover.on('blur', () => popover?.close());
  popover.on('closed', () => {
    popover = null;
    popoverClosedAt = now();
    if (uiTimer) { clearInterval(uiTimer); uiTimer = null; }
  });
  // Push state only while the popover exists: zero UI cost the rest of the time.
  uiTimer = setInterval(() => {
    if (popover && !popover.isDestroyed()) popover.webContents.send('ui:state', snapshot());
  }, 100);
}

function layoutPopover(h: number): void {
  if (!popover || popover.isDestroyed() || !popoverGeom) return;
  const { x, bottom, area } = popoverGeom;
  const H = Math.min(Math.ceil(h), area.height - 16);
  const y = bottom ? area.y + area.height - H - 8 : area.y + 8;
  popover.setBounds({ x, y, width: 320, height: H });
  if (!popover.isVisible()) popover.show();
}

function fromPopover(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  return popover !== null && !popover.isDestroyed() && e.sender === popover.webContents;
}

function onAction(a: UiAction): void {
  switch (a) {
    case 'recalibrate': engine.recalibrate(); break;
    case 'pause': applyVerdict(engine.pause(now())); break;
    case 'camera-settings': void shell.openExternal('ms-settings:privacy-webcam'); break;
    case 'quit': app.quit(); break;
  }
}

// ---------------------------------------------------------------- boot

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => togglePopover());
  app.on('window-all-closed', () => { /* tray app: stay alive */ });
  void boot();
}

async function boot(): Promise<void> {
  await app.whenReady();
  app.setAppUserModelId('dev.adhi.dotshield');
  serveApp();
  lockdown(session.defaultSession);

  settingsFile = path.join(app.getPath('userData'), 'settings.json');
  settings = loadSettings(settingsFile);
  engine = new Engine(engineCfg(settings));
  overlay = new OverlayManager(path.join(DIST, 'preload.js'));
  overlay.rebuild();
  createSensor();

  tray = new Tray(nativeImage.createFromBitmap(renderTrayBitmap(32, { fg: [255, 255, 255], centerRed: false }), { width: 32, height: 32, scaleFactor: 2 }));
  tray.on('click', togglePopover);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Pause 10 s', click: () => onAction('pause') },
    { label: 'Quit', click: () => app.quit() }
  ]));
  readTaskbarTheme();
  nativeTheme.on('updated', readTaskbarTheme);
  updateTray();

  ipcMain.on('sensor:ready', (e, r: SensorReady) => { if (fromSensor(e)) onReady(r); });
  ipcMain.on('sensor:obs', (e, o: Observation) => { if (fromSensor(e)) onObs(o); });
  ipcMain.on('sensor:beat', e => { if (fromSensor(e) && camera === 'running') engine.beat(now()); });
  ipcMain.on('sensor:fail', e => { if (fromSensor(e) && camera === 'running') applyVerdict(engine.fault(now())); });
  ipcMain.handle('ui:get', e => (fromPopover(e) ? snapshot() : null));
  ipcMain.on('ui:set', (e, p: unknown) => { if (fromPopover(e)) applySettings(sanitize(p)); });
  ipcMain.on('ui:act', (e, a: UiAction) => { if (fromPopover(e)) onAction(a); });
  ipcMain.on('ui:resize', (e, h: unknown) => { if (fromPopover(e) && typeof h === 'number' && h >= 200 && h <= 1400) layoutPopover(h); });

  screen.on('display-added', () => overlay.rebuild());
  screen.on('display-removed', () => overlay.rebuild());
  screen.on('display-metrics-changed', () => overlay.rebuild());

  // Camera fully off while the machine sleeps or the session is locked; shield immediately on return.
  const off = () => { suspended = true; stopProtection(); };
  const on = () => { suspended = false; startProtection(); };
  powerMonitor.on('suspend', off);
  powerMonitor.on('lock-screen', off);
  powerMonitor.on('resume', on);
  powerMonitor.on('unlock-screen', on);

  // Escape hatch if the shield ever gets in the way: Ctrl+Alt+Esc pauses for 10 s, again to re-arm.
  globalShortcut.register('Control+Alt+Escape', () => applyVerdict(engine.togglePause(now())));

  tickTimer = setInterval(tick, 250);
  app.setLoginItemSettings({ openAtLogin: settings.openAtLogin });

  const wait = () => (sensor?.webContents.isLoading() ? setTimeout(wait, 100) : startProtection());
  wait();
}

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (tickTimer) clearInterval(tickTimer);
  overlay?.destroy();
});

