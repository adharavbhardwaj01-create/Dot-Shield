/** Shared by the popover and the overlay: 5x7 dot-matrix letters and the pose dot-grid. */

const BLANK = ['00000', '00000', '00000', '00000', '00000', '00000', '00000'];
const G: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  ' ': BLANK
};

export const RED = '#d71921';

function prepare(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha = 1): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

export function drawWord(canvas: HTMLCanvasElement, text: string, pitch: number, color: string, ghost = 0.1): void {
  const chars = [...text.toUpperCase()];
  const cols = Math.max(chars.length * 6 - 1, 1);
  const ctx = prepare(canvas, cols * pitch, 7 * pitch);
  chars.forEach((ch, n) => {
    const rows = G[ch] ?? BLANK;
    rows.forEach((row, r) => {
      [...row].forEach((bit, c) => {
        dot(ctx, (n * 6 + c + 0.5) * pitch, (r + 0.5) * pitch, pitch * 0.4, color, bit === '1' ? 1 : ghost);
      });
    });
  });
}

/**
 * Live pose view: dim dots = safe zone, bright dot = your head, red when shielded.
 * If the dot moves the wrong way on your camera, negate yaw/pitch here (display only).
 */
export function drawField(canvas: HTMLCanvasElement, size: number, yaw: number, pitch: number, limit: number, shielded: boolean): void {
  const n = 17, span = 60;
  const ctx = prepare(canvas, size, size);
  const cell = size / n, half = (n - 1) / 2;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const gx = ((i - half) / half) * span;
      const gy = ((half - j) / half) * span;
      const inside = Math.abs(gx) <= limit + 0.1 && Math.abs(gy) <= limit * 0.9 + 0.1;
      const lit = Math.hypot(gx - yaw, gy - pitch) < 7;
      const color = lit ? (shielded ? RED : '#ffffff') : '#ffffff';
      const alpha = lit ? 1 : inside ? 0.32 : 0.09;
      dot(ctx, (i + 0.5) * cell, (j + 0.5) * cell, cell * (lit ? 0.26 : 0.14), color, alpha);
    }
  }
}

/** Draw a small dot-matrix icon. `cell` returns a CSS colour for a lit dot, or null for an empty cell. */
export function drawIcon(
  canvas: HTMLCanvasElement, cols: number, rows: number, pitch: number,
  cell: (x: number, y: number) => string | null
): void {
  const ctx = prepare(canvas, cols * pitch, rows * pitch);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const c = cell(x, y);
      if (c) dot(ctx, (x + 0.5) * pitch, (y + 0.5) * pitch, pitch * 0.4, c);
    }
  }
}
