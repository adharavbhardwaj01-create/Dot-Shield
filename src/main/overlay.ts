import { BrowserWindow, screen } from 'electron';
import type { Scene } from '../core/types';

/**
 * One opaque black window per display, pre-created hidden so that showing is a single fast call.
 * (One window per display, not one spanning window: mixed-DPI spans are unreliable in Electron.)
 */
export class OverlayManager {
  private wins: BrowserWindow[] = [];
  private shown = false;
  private gen = 0;
  private keepOnTop: NodeJS.Timeout | null = null;
  private scene: Scene = 'plain';

  constructor(private preload: string) {}

  get isShown(): boolean { return this.shown; }

  rebuild(): void {
    const wasShown = this.shown;
    for (const w of this.wins) if (!w.isDestroyed()) w.destroy();
    this.wins = screen.getAllDisplays().map(d => {
      const w = new BrowserWindow({
        x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
        frame: false, show: false, skipTaskbar: true, focusable: false,
        resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
        hasShadow: false, backgroundColor: '#000000', enableLargerThanScreen: true,
        webPreferences: { preload: this.preload, sandbox: true, contextIsolation: true, spellcheck: false }
      });
      w.setBounds(d.bounds);   // second setBounds fixes mixed-DPI placement
      w.setMenuBarVisibility(false);
      void w.loadURL('app://local/overlay.html');
      w.webContents.once('did-finish-load', () => w.webContents.send('overlay:scene', this.scene));
      return w;
    });
    if (wasShown) this.show();
  }

  /** Pick which black screen the windows show. Call before show() so the first paint is right. */
  setScene(s: Scene): void {
    if (s === this.scene) return;
    this.scene = s;
    for (const w of this.wins) if (!w.isDestroyed()) w.webContents.send('overlay:scene', s);
  }

  show(): void {
    this.gen++;
    this.shown = true;
    if (this.wins.length === 0) this.rebuild();
    for (const w of this.wins) {
      if (w.isDestroyed()) continue;
      w.setOpacity(1);
      w.setAlwaysOnTop(true, 'screen-saver');
      w.showInactive();
      w.moveTop();
    }
    if (!this.keepOnTop) {
      // Re-assert z-order while shielded (Start menu, notifications and the taskbar can steal topmost).
      this.keepOnTop = setInterval(() => { for (const w of this.wins) if (!w.isDestroyed()) w.moveTop(); }, 1000);
    }
  }

  hide(animated = true): void {
    this.gen++;
    this.shown = false;
    if (this.keepOnTop) { clearInterval(this.keepOnTop); this.keepOnTop = null; }
    const g = this.gen;
    const live = this.wins.filter(w => !w.isDestroyed());
    if (!animated) { for (const w of live) w.hide(); return; }
    let step = 0;
    const steps = 5;
    const t = setInterval(() => {
      if (g !== this.gen) { clearInterval(t); return; }   // a newer show() wins
      step++;
      for (const w of live) if (!w.isDestroyed()) w.setOpacity(Math.max(0, 1 - step / steps));
      if (step >= steps) { clearInterval(t); for (const w of live) if (!w.isDestroyed()) w.hide(); }
    }, 24);
  }

  destroy(): void {
    if (this.keepOnTop) clearInterval(this.keepOnTop);
    for (const w of this.wins) if (!w.isDestroyed()) w.destroy();
    this.wins = [];
  }
}
