/* Browsers that vanish without a goodbye. */
import { check, until, world } from './harness.mjs';
const w = await world({ keep: 8000 });
const [host, gus, kim] = await Promise.all([w.person('Hanna'), w.person('Gus'), w.person('Kim')]);
const code = await host.create();
await Promise.all([gus.join(code), kim.join(code)]);
await until('three people are in the room', async () => (await kim.people()).length === 3);
let t = Date.now();
kim.crash();
await until('a crashed guest is noticed', async () => (await host.people()).some((p) => p.includes('Reconnecting')), 25000);
check(Date.now() - t < 20000, 'within 20 s', `${((Date.now() - t) / 1000).toFixed(1)} s`);
await until('and leaves the list when they do not come back', async () => (await host.people()).length === 2 && (await gus.people()).length === 2, 12000);
t = Date.now();
host.crash();
await until('the guests notice that the host is gone', async () => gus.panel.isVisible('#lost'), 25000);
check(Date.now() - t < 20000, 'within 20 s', `${((Date.now() - t) / 1000).toFixed(1)} s`);
await until('and give up when the host does not come back', async () => (await gus.panel.textContent('#error')).includes('did not answer any more') && gus.panel.isVisible('#start'), 25000);

// a host that hangs up on the first call without a word, and answers the second one
const other = await w.person('Olga'), fake = await other.ctx.newPage();
await fake.goto(other.panel.url());
await fake.addScriptTag({ url: '/vendor/peerjs.min.js' });
await fake.evaluate(async () => {
  const { signal } = await chrome.storage.local.get('signal'), { delay, jitter, ...server } = signal;
  const p = new Peer('goon2gether-aaaabbbbcccc', server); window.calls = 0;
  await new Promise((r) => p.on('open', r));
  p.on('connection', (c) => c.on('open', () => {
    if (++window.calls === 1) return c.close();
    c.send(JSON.stringify({ t: 'welcome', you: c.peer, room: { hostId: 'host', people: [{ id: 'host', name: 'Fake', phase: 'idle' }], queue: [], pending: [], current: null, playback: null } }));
  }));
});
await gus.join('aaaa-bbbb-cccc');
await until('a guest calls again when the first call breaks off', async () => (await gus.people()).some((x) => x.includes('Fake')) && (await fake.evaluate(() => window.calls)) === 2);
await w.end();
