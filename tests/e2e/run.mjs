/* Runs the browser tests side by side (about a minute and a half). Pass names to run only some: node tests/e2e/run.mjs queue */
import { spawn } from 'node:child_process';
import path from 'node:path';
const names = process.argv.length > 2 ? process.argv.slice(2) : ['sync', 'queue', 'people', 'crash', 'social', 'control', 'tabs', 'update'];
const results = await Promise.all(names.map((n) => new Promise((done) => {
  let out = '';
  const p = spawn(process.execPath, [path.join(import.meta.dirname, n + '.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] });
  const stop = setTimeout(() => { out += 'FAIL took longer than 3 minutes\n'; p.kill(); }, 180000);
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
  p.on('close', (code) => { clearTimeout(stop); done({ n, code, out }); });
})));
for (const r of results) console.log(`\n== ${r.n}\n${r.out.trimEnd()}`);
process.exit(results.every((r) => r.code === 0) ? 0 : 1);
