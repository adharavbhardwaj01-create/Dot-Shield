import { drawField, drawWord, RED } from './dotfont';
import type { UiState } from '../core/api';
import type { Settings } from '../core/types';
import '../core/global.d';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const api = window.uiApi;
let state: UiState | null = null;
let wordKey = '';

const sgn = (n: number) => (n >= 0 ? '+' : '-') + Math.abs(Math.round(n)).toString().padStart(2, '0');

function render(s: UiState): void {
  state = s;
  const key = `${s.word}|${s.shielded}`;
  if (key !== wordKey) {
    wordKey = key;
    drawWord($('word') as HTMLCanvasElement, s.word, 5.5, s.word === 'SHIELD' ? RED : '#ffffff');
  }
  $('led').classList.toggle('on', s.shielded);
  $('sub').textContent = s.subtitle;
  drawField($('field') as HTMLCanvasElement, 240, s.yawDev, s.pitchDev, s.limitDeg, s.shielded);
  $('ry').textContent = sgn(s.yawDev);
  $('rp').textContent = sgn(s.pitchDev);
  $('rg').textContent = s.gazeDev.toFixed(2);

  for (const k of ['enabled', 'watchViewers', 'overlayMessages', 'openAtLogin'] as const) {
    $(`t-${k}`).setAttribute('aria-checked', String(s.settings[k]));
  }
  document.querySelectorAll<HTMLButtonElement>('#sens button').forEach(b =>
    b.classList.toggle('on', b.dataset.v === s.settings.sensitivity));
  document.querySelectorAll<HTMLButtonElement>('#lock button').forEach(b =>
    b.classList.toggle('on', Number(b.dataset.v) === s.settings.lockAfterMin));

  $('warn').textContent = s.virtualCam ? 'VIRTUAL CAMERA IN USE. BACKGROUND EFFECTS CAN HIDE A 2ND VIEWER.' : '';
  $('b-cam').hidden = s.camera !== 'denied';
  $('foot').textContent = `${s.fps} FPS · ${s.tier} · 0 B TO DISK`;
  fit();
}

let lastH = 0;
/** Ask the main process to size the window to the content (it differs with warnings and screen size). */
function fit(): void {
  const h = Math.ceil(document.body.getBoundingClientRect().height);
  if (h !== lastH && h > 0) { lastH = h; api.resize(h); }
}

for (const k of ['enabled', 'watchViewers', 'overlayMessages', 'openAtLogin'] as const) {
  $(`t-${k}`).addEventListener('click', () => {
    if (state) api.set({ [k]: !state.settings[k] } as Partial<Settings>);
  });
}
$('sens').addEventListener('click', e => {
  const v = (e.target as HTMLElement).dataset.v;
  if (v) api.set({ sensitivity: v as Settings['sensitivity'] });
});
$('lock').addEventListener('click', e => {
  const v = (e.target as HTMLElement).dataset.v;
  if (v !== undefined) api.set({ lockAfterMin: Number(v) });
});
$('b-recal').addEventListener('click', () => api.act('recalibrate'));
$('b-pause').addEventListener('click', () => api.act('pause'));
$('b-cam').addEventListener('click', () => api.act('camera-settings'));
$('b-quit').addEventListener('click', () => api.act('quit'));

api.onState(render);
void api.get().then(s => { if (s) render(s); });
