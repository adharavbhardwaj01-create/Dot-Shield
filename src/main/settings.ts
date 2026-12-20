import * as fs from 'node:fs';
import { DEFAULT_SETTINGS } from '../core/types';
import type { Settings } from '../core/types';

const validators: { [K in keyof Settings]: (v: unknown) => boolean } = {
  enabled: v => typeof v === 'boolean',
  sensitivity: v => v === 'strict' || v === 'balanced' || v === 'lenient',
  watchViewers: v => typeof v === 'boolean',
  lockAfterMin: v => typeof v === 'number' && [0, 1, 3, 5, 10].includes(v),
  openAtLogin: v => typeof v === 'boolean',
  overlayMessages: v => typeof v === 'boolean'
};

/** Keep only known keys with valid values. Used for the file on disk and for IPC from the UI. */
export function sanitize(input: unknown): Partial<Settings> {
  const out: Record<string, unknown> = {};
  if (typeof input !== 'object' || input === null) return out as Partial<Settings>;
  for (const k of Object.keys(validators) as (keyof Settings)[]) {
    const v = (input as Record<string, unknown>)[k];
    if (v !== undefined && validators[k](v)) out[k] = v;
  }
  return out as Partial<Settings>;
}

export function loadSettings(file: string): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...sanitize(JSON.parse(fs.readFileSync(file, 'utf8'))) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(file: string, s: Settings): void {
  try { fs.writeFileSync(file, JSON.stringify(s, null, 2)); } catch { /* settings are best-effort */ }
}
