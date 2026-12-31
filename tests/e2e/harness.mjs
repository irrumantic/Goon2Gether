/* Real browsers with the real extension, against a local PeerJS server and a local web server that plays every site.
   Nothing leaves this computer. */
import { chromium } from 'playwright';
import { PeerServer } from 'peer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = path.join(ROOT, 'tmp');
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- results ---------- */
let failed = 0;
export function check(ok, text, extra = '') { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}${extra ? `  (${extra})` : ''}`); }
export async function until(text, probe, ms = 15000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { try { last = await probe(); if (last) { check(true, text); return last; } } catch (e) { last = e.message; } await wait(100); }
  check(false, text, 'last: ' + JSON.stringify(last));
  return null;
}

/* ---------- test videos and certificate, made once ---------- */
function once(name, make) {
  const file = path.join(TMP, name);
  if (!fs.existsSync(file)) { fs.mkdirSync(TMP, { recursive: true }); const part = `${file}.${process.pid}${path.extname(name)}`; make(part); fs.renameSync(part, file); }
  return file;
}
const video = (name, seconds) => once(name, (f) => execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc=s=320x180:r=10:d=${seconds}`,
  '-f', 'lavfi', '-i', `sine=d=${seconds}`, '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '120k', '-g', '20', '-c:a', 'libopus', '-b:a', '24k', f]));

/* ---------- the web: any host name, any page ---------- */
async function web(served) {
  const files = { '/long.webm': video('long.webm', 720), '/short.webm': video('short.webm', 8) };
  const pem = once('cert.pem', (f) => {
    const key = f + '.key';
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-subj', '/CN=localhost', '-keyout', key, '-out', f], { stdio: 'ignore' });
    fs.appendFileSync(f, fs.readFileSync(key)); fs.unlinkSync(key);
  });
  const server = https.createServer({ key: fs.readFileSync(pem), cert: fs.readFileSync(pem) }, (q, r) => {
    const u = new URL(q.url, 'https://' + q.headers.host), file = files[u.pathname];
    if (u.hostname === 'raw.githubusercontent.com') { r.statusCode = served.version === null ? 404 : 200; return r.end(JSON.stringify({ version: served.version })); }
    if (!file) {
      if (u.searchParams.has('embed')) { r.setHeader('content-type', 'text/html'); return r.end(`<!doctype html><title>Embedded</title><iframe src="https://player.example.net/watch?v=inner" allow="autoplay; fullscreen" style="width:640px;height:400px;border:0"></iframe>`); }
      if (u.pathname === '/novideo') { r.setHeader('content-type', 'text/html'); return r.end('<!doctype html><title>No video here</title><p>text'); }
      const src = u.searchParams.get('len') === 'short' ? '/short.webm' : '/long.webm';
      r.setHeader('content-type', 'text/html');
      if (u.searchParams.has('strict')) r.setHeader('content-security-policy', "frame-src 'none'; script-src 'unsafe-inline'");
      return r.end(`<!doctype html><title>Video ${u.searchParams.get('v') ?? ''} on ${u.hostname}</title><body style="margin:0;background:#222">
        <div id=box style="width:640px;height:360px"><video id=v ${['loop', 'controls'].filter((a) => u.searchParams.has(a)).join(' ')} src="${u.searchParams.has('advert') ? '/short.webm' : src}" style="width:100%;height:100%"></video></div><div id=bar style="width:640px;height:20px;background:#555"></div><p>text</p>
        <script>if (!v.controls) v.onclick = () => (v.paused ? v.play() : v.pause());
          { let drag = false, was; const to = (e) => { v.currentTime = Math.max(0, e.offsetX / 640) * v.duration; };      // a seek bar like the ones sites draw
          bar.onpointerdown = (e) => { bar.setPointerCapture(e.pointerId); drag = true; was = !v.paused; v.pause(); to(e); }; bar.onpointermove = (e) => drag && to(e); bar.onpointerup = () => { drag = false; if (was) v.play(); }; }
        window.typed = []; addEventListener('keydown', (e) => window.typed.push(e.key), true); addEventListener('keydown', (e) => ({ k: () => (v.paused ? v.play() : v.pause()), l: () => { v.currentTime += 30; }, f: () => { v.playbackRate = 1.5; } })[e.key]?.())</script>
        ${u.searchParams.has('advert') ? `<script>v.addEventListener('ended', () => { document.title += ' after the advert'; v.src = '${src}'; v.play(); }, { once: true })</script>` : ''}`);
    }
    const size = fs.statSync(file).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
    const from = m ? +m[1] : 0, to = m && m[2] ? +m[2] : size - 1;
    r.writeHead(m ? 206 : 200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(m && { 'content-range': `bytes ${from}-${to}/${size}` }) });
    fs.createReadStream(file, { start: from, end: to }).on('error', () => r.destroy()).pipe(r);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server;
}

/* ---------- people ---------- */
export async function world({ delay = 0, jitter = 0, keep } = {}) {   // keep: how long somebody who has lost the connection can come back, in ms
  // the newest version, as far as the public repository says; null: it does not answer
  const served = { version: JSON.parse(fs.readFileSync(path.join(ROOT, 'extension/manifest.json'))).version };
  const server = await web(served), port = server.address().port;
  const peerPort = await new Promise((r) => { const s = PeerServer({ port: 0, host: '127.0.0.1', path: '/' }, (l) => r(l.address().port)); s.on('error', () => {}); });
  const signal = { host: '127.0.0.1', port: peerPort, path: '/', secure: false, config: { iceServers: [] }, delay, jitter, ...(keep && { keep }) };
  const everyone = [];

  /** access: the sites this person allows. Everything, unless they have limited it in Chrome's settings.
      ask: as a host, do they decide who gets in? Off here, so that only the test about it has to answer.
      skew: how wrong this person's clock is, in ms. The pages keep the real time, so the measurements are not affected. */
  async function person(name, { access = ['*://*/*'], ask = false, skew = 0 } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'g2g-')), ext = path.join(dir, 'ext');
    fs.cpSync(path.join(ROOT, 'extension'), ext, { recursive: true });
    const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json')));
    fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify({ ...manifest, host_permissions: access }));
    if (skew) for (const f of ['shared/clock.js', 'content/drift.js']) {
      const file = path.join(ext, f);
      fs.writeFileSync(file, `if (!globalThis.__skew) { const now = Date.now; Date.now = () => now() + ${skew}; globalThis.__skew = 1; }\n` + fs.readFileSync(file, 'utf8'));
    }
    const ctx = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
      channel: 'chromium', headless: true, viewport: { width: 900, height: 600 }, ignoreHTTPSErrors: true,
      args: ['--no-sandbox', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-features=WebRtcHideLocalIpsWithMdns',
        '--autoplay-policy=document-user-activation-required', '--ignore-certificate-errors', '--no-proxy-server', `--host-resolver-rules=MAP *:443 127.0.0.1:${port}`],
    });
    // measures from inside the page, independent of what the extension believes
    await ctx.addInitScript(() => {
      window.__s = [];
      setInterval(() => { const v = document.querySelector('video'); if (v) window.__s.push([Date.now(), v.currentTime, v.paused || v.seeking, v.playbackRate]); }, 100);
    });
    const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
    const panel = await ctx.newPage();
    const errors = [];
    panel.on('pageerror', (e) => errors.push(e.message));
    worker.on?.('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const url = `chrome-extension://${new URL(worker.url()).host}/sidepanel/panel.html`;
    await panel.goto(url);
    await panel.evaluate((s) => chrome.storage.local.set(s), { signal, roomDefaults: { ask } });
    const me = {
      name, ctx, panel, errors, ext,
      view: () => me.panel.evaluate(() => chrome.runtime.sendMessage({ to: 'room', t: 'view' })),
      tab: () => ctx.pages().find((p) => p.url().startsWith('https:')) ?? null,
      async create() { await me.panel.fill('#name', name); await me.panel.click('#createForm button'); await me.panel.waitForSelector('#room:not([hidden])'); return me.panel.textContent('#roomCode'); },
      async join(code) { await me.panel.fill('#name', name); await me.panel.fill('#code', code); await me.panel.click('#joinForm button'); },
      async add(link) { await me.panel.fill('#url', link); await me.panel.click('#addForm button'); },
      queue: () => me.panel.$$eval('#queueList li p:first-child', (l) => l.map((e) => e.textContent)),
      pending: () => me.panel.$$eval('#pendingList li .url', (l) => l.map((e) => e.textContent)),
      people: () => me.panel.$$eval('#peopleList li', (l) => l.map((e) => e.innerText.replace(/\s+/g, ' '))),
      video: async (fn, arg) => me.tab().evaluate(`(${fn})(document.querySelector('video'), ${JSON.stringify(arg)})`),
      say: async (text) => { await me.panel.click('#chatTab'); await me.panel.fill('#message', text); await me.panel.click('#chatForm button'); },
      chat: () => me.panel.$$eval('#log p', (l) => l.map((e) => e.textContent)),
      badge: () => ctx.serviceWorkers()[0].evaluate(() => chrome.action.getBadgeText({})),
      /** What the extension shows in the video tab, or where a button of it is. The page cannot see this; the debugger can. */
      async overlay(label) {
        const cdp = await ctx.newCDPSession(me.tab());
        try {
          const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true }), found = [];
          const walk = (n, inside) => {
            if (inside && n.nodeType === 3) found.push(n);
            for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? []).filter((r) => r.shadowRootType === 'closed')]) walk(c, inside || c.shadowRootType === 'closed');
          };
          walk(root, false);
          if (!label) return found.map((n) => n.nodeValue.trim()).join(' | ');
          const node = found.find((n) => n.nodeValue === label);
          if (!node) return null;
          const [x1, y1, , , x2, y2] = (await cdp.send('DOM.getBoxModel', { nodeId: node.parentId ?? node.nodeId })).model.content;
          return [(x1 + x2) / 2, (y1 + y2) / 2];
        } finally { await cdp.detach(); }
      },
      async press(label) { await me.tab().mouse.click(...await me.overlay(label)); },
      async closePanel() { await me.panel.close(); },
      async openPanel() { me.panel = await ctx.newPage(); me.panel.on('pageerror', (e) => errors.push(e.message)); await me.panel.goto(url); },
      /** A keyboard shortcut. The real keys belong to the browser window, which a test cannot press */
      shortcut: (name) => ctx.serviceWorkers().at(-1).evaluate((n) => chrome.commands.onCommand.dispatch(n), name),
      /** Something in the page that nobody has clicked for: a script of the site, or a media key */
      async unasked(code) { const cdp = await ctx.newCDPSession(me.tab()); try { return (await cdp.send('Runtime.evaluate', { expression: code, userGesture: false, awaitPromise: true, returnByValue: true })).result.value; } finally { await cdp.detach(); } },
      /** A real key press in the video tab, as opposed to a script that changes the video */
      key: async (k) => { await me.tab().bringToFront(); await me.tab().keyboard.press(k); },
      /** Drags the mouse along a seek bar, rests a moment, and returns what "meanwhile" says before letting go */
      async drag(x1, x2, y, meanwhile, rest = 500) {
        const m = me.tab().mouse;
        await me.tab().bringToFront(); await m.move(x1, y); await m.down();
        for (let i = 1; i <= 10; i++) { await m.move(x1 + ((x2 - x1) * i) / 10, y); await wait(140); }
        await wait(rest);
        const seen = await meanwhile();
        await m.up();
        return seen;
      },
      /** Opens a page in a tab of their own, in front, like anybody who browses */
      async browse(link) { const t = await ctx.newPage(); await t.goto(link); await t.bringToFront(); return t; },
      samples: async () => me.tab().evaluate(() => window.__s),
      /** host: gives or takes a right of one person, or of everybody. words: as in "Gus can …" */
      async right(name, words) {
        await me.panel.click('#peopleTab');
        const fold = `#peopleList summary[aria-label="What ${name} can do"]`;
        if (!(await me.panel.$eval(fold, (s) => s.parentElement.open))) await me.panel.click(fold);
        await me.panel.click(`#peopleList input[aria-label="${name} can ${words}"]`);
      },
      async everybody(...words) { await me.panel.click('#peopleTab'); for (const x of words) await me.panel.click(`#roomOptions input[aria-label="Everybody can ${x}"]`); },
      /** The computer sleeps: nothing runs, nothing is sent, and nobody is told */
      async sleep(ms) { execFileSync('pkill', ['-STOP', '-f', dir]); await wait(ms); execFileSync('pkill', ['-CONT', '-f', dir]); },
      crash() { execFileSync('pkill', ['-9', '-f', dir]); },      // no goodbye; the folder name is unique to this person
      async close() { await ctx.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true }); },
    };
    everyone.push(me);
    return me;
  }
  async function end() {
    for (const p of everyone) check(!p.errors.length, `no script errors for ${p.name}`, p.errors.slice(0, 3).join(' | '));
    await Promise.all(everyone.map((p) => p.close()));
    console.log(failed ? `${failed} FAILED` : 'all good');
    process.exit(failed ? 1 : 0);
  }
  return { person, end, served };
}

/** Distance between two videos over time, in seconds, from samples both pages took on the same clock. */
export function compare(host, guest, from, to, duration = Infinity) {   // duration: of a video that starts over by itself
  const out = [];
  let i = 0;
  for (const [t, pos, still] of guest) {
    if (t < from || t > to) continue;
    while (i < host.length - 2 && host[i + 1][0] < t) i++;
    const [a, b] = [host[i], host[i + 1]];
    if (b && a && b[1] < a[1] - 1) continue;                             // it is starting over right now
    if (!a || !b || t < a[0] || t > b[0] || b[0] - a[0] > 400) continue;
    if (still !== a[2] && duration < Infinity && Math.min(pos, duration - pos) < 1) continue;   // ... or was a moment ago
    if (still !== a[2]) { out.push({ t, d: Infinity }); continue; }      // one plays while the other stands still
    const d = Math.abs(pos - (a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0])));
    out.push({ t, d: Math.min(d, Math.abs(duration - d)) });
  }
  const s = out.map((o) => o.d).sort((x, y) => x - y), q = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
  return { n: s.length, median: q(0.5), p95: q(0.95), max: s.at(-1), over: s.filter((d) => d > 0.25).length };
}
export const show = (c) => `${c.n} samples, median ${(c.median * 1000).toFixed(0)} ms, 95 % under ${(c.p95 * 1000).toFixed(0)} ms, worst ${(c.max * 1000).toFixed(0)} ms`;
