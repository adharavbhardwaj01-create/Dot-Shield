import { build } from 'esbuild';
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const files = readdirSync('test').filter(f => f.endsWith('.test.ts'));
await build({
  entryPoints: files.map(f => `test/${f}`),
  outdir: '.test-out',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['node:*']
});
const out = files.map(f => `.test-out/${f.replace(/\.ts$/, '.js')}`);
const r = spawnSync(process.execPath, ['--test', ...out], { stdio: 'inherit' });
process.exit(r.status ?? 1);
