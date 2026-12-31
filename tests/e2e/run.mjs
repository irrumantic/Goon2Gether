/* Runs the browser tests side by side (about two and a half minutes). Pass names to run only some: node tests/e2e/run.mjs queue
   Each one starts three or four browsers. With all of them at once on four cores, videos fell out of step for that reason alone. */
import { spawn } from 'node:child_process';
import path from 'node:path';
const names = process.argv.length > 2 ? process.argv.slice(2) : ['lost', 'control', 'tabs', 'sync', 'social', 'rooms', 'crash', 'people', 'queue', 'update', 'keys'];   // the long ones first
const AT_ONCE = 6;
let good = true;

const run = (name) => new Promise((done) => {
  let out = '';
  const p = spawn(process.execPath, [path.join(import.meta.dirname, name + '.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] });
  const stop = setTimeout(() => { out += 'FAIL took longer than 3 minutes\n'; p.kill(); }, 180000);
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
  p.on('close', (code) => { clearTimeout(stop); if (code !== 0) good = false; console.log(`\n== ${name}\n${out.trimEnd()}`); done(); });
});
await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (names.length) await run(names.shift()); }));
process.exit(good ? 0 : 1);
