/** Renders the 3x3 dot-matrix tray glyph as a raw BGRA bitmap (no image assets to ship). */
export function renderTrayBitmap(
  size: number,
  opts: { fg: [number, number, number]; centerRed: boolean }
): Buffer {
  const buf = Buffer.alloc(size * size * 4);
  const pitch = size * 0.28;
  const r = size * 0.095;
  const red: [number, number, number] = [215, 25, 33];
  for (let gy = 0; gy < 3; gy++) {
    for (let gx = 0; gx < 3; gx++) {
      const cx = size / 2 + (gx - 1) * pitch;
      const cy = size / 2 + (gy - 1) * pitch;
      const [R, G, B] = gx === 1 && gy === 1 && opts.centerRed ? red : opts.fg;
      const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(size - 1, Math.ceil(cx + r + 1));
      const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(size - 1, Math.ceil(cy + r + 1));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          const a = Math.max(0, Math.min(1, r + 0.5 - d));
          if (a <= 0) continue;
          const i = (y * size + x) * 4;
          const alpha = Math.round(a * 255);
          if (alpha > (buf[i + 3] as number)) {
            buf[i] = B; buf[i + 1] = G; buf[i + 2] = R; buf[i + 3] = alpha;
          }
        }
      }
    }
  }
  return buf;
}
