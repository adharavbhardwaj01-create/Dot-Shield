import type { Scene } from '../core/types';
import { drawIcon, drawWord, RED } from './dotfont';

const COPY: Record<Exclude<Scene, 'plain'>, { title: string; sub: string }> = {
  hidden: { title: 'SCREEN HIDDEN', sub: 'LOOK BACK TO PICK UP WHERE YOU LEFT OFF' },
  sideeye: { title: 'SIDE EYE DETECTED', sub: 'SOMEONE ELSE IS LOOKING AT YOUR SCREEN' },
  fault: { title: 'CAMERA LOST', sub: 'SCREEN STAYS HIDDEN UNTIL THE CAMERA IS BACK' }
};

const WHITE = 'rgba(255,255,255,0.92)';

/** Two eyes with the pupils pushed to the side. */
function sideEyes(c: HTMLCanvasElement): void {
  drawIcon(c, 20, 9, 7, (x, y) => {
    if (x === 9 || x === 10) return null;
    const cx = x < 9 ? 4 : 15;
    if (Math.hypot(x - (cx + 2.2), y - 4) <= 1.5) return RED;
    const d = Math.hypot(x - cx, y - 4);
    return d >= 3.2 && d <= 4.5 ? WHITE : null;
  });
}

/** One eye with a diagonal slash cut through it. */
function eyeSlash(c: HTMLCanvasElement, accent: string): void {
  const cols = 19, rows = 11, cx = 9, cy = 5;
  const x0 = 2, y0 = 10, dx = 14, dy = -10;          // slash from (2,10) to (16,0)
  const len = Math.hypot(dx, dy);
  drawIcon(c, cols, rows, 6, (x, y) => {
    const dist = Math.abs((x - x0) * dy - (y - y0) * dx) / len;
    const onLine = x >= x0 && x <= x0 + dx;
    if (onLine && dist < 0.55) return accent;
    if (onLine && dist < 1.5) return null;           // gap either side of the slash
    if (Math.hypot(x - cx, y - cy) <= 1.8) return WHITE;
    const v = ((x - cx) / 9) ** 2 + ((y - cy) / 4.6) ** 2;
    return v >= 0.75 && v <= 1.2 ? WHITE : null;
  });
}

function el(tag: string, cls: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Paints one of the four black screens into `root`. Used by the overlay windows and the preview page. */
export function renderScene(root: HTMLElement, scene: Scene): void {
  root.className = `sc sc-${scene}`;
  root.textContent = '';
  if (scene === 'plain') {
    // Minimal mode: tells an onlooker nothing about why the screen is dark.
    const w = document.createElement('canvas');
    drawWord(w, 'SHIELD', 4, 'rgba(255,255,255,0.16)', 0);
    root.append(w, el('div', 'r'));
    return;
  }
  const card = el('div', 'card');
  const icon = document.createElement('canvas');
  if (scene === 'sideeye') sideEyes(icon); else eyeSlash(icon, scene === 'fault' ? RED : '#ffffff');
  card.append(icon, el('div', 'title', COPY[scene].title), el('div', 'sub', COPY[scene].sub));
  root.append(card);
}
