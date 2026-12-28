/* Coming back after the connection was lost. */
import { check, compare, show, until, wait, world } from './harness.mjs';
const w = await world({ keep: 30000 });
const [host, gus, kim, lou] = await Promise.all([w.person('Hanna', { ask: true }), w.person('Gus'), w.person('Kim'), w.person('Lou')]);
const code = await host.create();
await Promise.all([gus, kim, lou].map((p) => p.join(code)));
for (let n = 2; n <= 4; n++) { await host.panel.click('#waitingList button:text("Let in")'); await until(`${n} people are in the room`, async () => (await host.people()).length === n); }
await host.add('https://www.youtube.com/watch?v=one');
await until('a video waits', async () => (await gus.queue()).length === 1);
await host.panel.click('#queueList button:text("Play")');
await until('it plays', async () => [host, gus, kim, lou].every((p) => p.tab()) && (await Promise.all([host, gus, kim, lou].map((p) => p.video((v) => !v.paused && v.currentTime > 1)))).every(Boolean), 25000);
await host.right('Gus', 'write in the chat');

/* ----- the connection is lost ----- */
await gus.add('https://vimeo.com/7');
await until('Gus has a video in the queue', async () => (await host.queue()).length === 1);
await gus.panel.click('#videosTab');
const before = await gus.view();
const asleep = gus.sleep(21000);
await until('somebody whose computer sleeps keeps their place', async () => (await host.people()).some((p) => p.includes('Gus') && p.includes('Reconnecting')), 20000);
check((await host.people()).length === 4 && !(await host.chat()).includes('Gus left'), 'and has not left');
await kim.say('Did you miss me?');
await asleep;
await until('afterwards they are back by themselves', async () => !(await gus.panel.isVisible('#lost')) && (await host.people()).some((p) => p.startsWith('Gus') && !p.includes('Reconnecting')), 20000);
const after = await gus.view();
check(after.me === before.me && !(await host.panel.isVisible('#door')) && (await host.chat()).filter((t) => t === 'Gus joined').length === 1, 'as the same person, and nobody had to let them in');
check((await gus.chat()).filter((t) => t.includes('Did you miss me?')).length === 1, 'with the messages they have missed');
check(!!(await gus.panel.$('#queueList li:has-text("vimeo") button:text("Remove")')) && after.room.people.find((p) => p.id === after.me).rights.chat === false, 'their videos and their rights are still the same');
await wait(3500); const from = Date.now(); await wait(2500);
const c = compare(await host.samples(), await gus.samples(), from, Date.now()); check(c.n > 10 && c.max < 0.25, 'and they are in step', show(c));

/* ----- the computer of the host sleeps ----- */
const names = async (p) => (await p.view()).room.people.map((x) => `${x.id} ${x.name}${x.lost ? ' lost' : ''}`).join();
const together = await names(host);
const sleeping = host.sleep(21000);
await until('the guests notice, and stay in the room', async () => (await kim.panel.isVisible('#lost')) && (await kim.panel.isVisible('#room')) && (await lou.panel.isVisible('#lost')), 21000);
check(await kim.video((v) => !v.paused), 'their video goes on meanwhile');
await sleeping;
await until('afterwards everybody is back, as before', async () => (await names(host)) === together && !(await gus.panel.isVisible('#lost')) && !(await kim.panel.isVisible('#lost')) && !(await lou.panel.isVisible('#lost')), 30000);

/* ----- on the wire: what a place is worth ----- */
const raw = await kim.ctx.newPage(); await raw.goto(kim.panel.url()); await raw.addScriptTag({ url: '/vendor/peerjs.min.js' });
await raw.evaluate(async (code) => {
  const { signal } = await chrome.storage.local.get('signal'), { delay, jitter, keep, ...server } = signal;
  window.call = async (hello) => {
    const p = new Peer(server); await new Promise((r) => p.on('open', r));
    const c = p.connect('goon2gether-' + code.replace(/ /g, ''), { reliable: true }), got = []; await new Promise((r) => c.on('open', r));
    c.on('data', (d) => { const m = JSON.parse(d); if (m.t !== 'alive') got.push(m); });
    c.send(JSON.stringify({ t: 'hello', v: 4, name: 'Zoe', ...hello }));
    await new Promise((r) => setTimeout(r, 600));
    return { p, c, got };
  };
}, code);
await raw.evaluate(async () => { window.a = await call({}); });
await until('somebody new still has to ask', () => host.panel.isVisible('#door'));
await host.panel.click('#waitingList button:text("Let in")'); await wait(400);
const back = await raw.evaluate(async () => {
  const { you, ticket } = a.got.find((m) => m.t === 'welcome'); window.mine = { you, ticket };
  a.p.destroy();                                                         // gone without a word
  const b = await call({ ticket }), again = b.got.find((m) => m.t === 'welcome'); window.b = b;
  const thief = await call({ ticket: 'guess' }), known = await call({ ticket: you });
  const out = { same: again?.you === you, first: b.got[0].t, guess: thief.got.map((m) => m.t), byId: known.got.map((m) => m.t), told: JSON.stringify(again.room).includes(ticket) };
  thief.p.destroy(); known.p.destroy(); return out;
});
check(back.same && back.first === 'welcome', 'the ticket brings the same person back, without asking', JSON.stringify(back));
check(back.guess.join() === 'waiting' && back.byId.join() === 'waiting' && !back.told, 'nobody else can take the place, and the room does not show the ticket');
await until('the others are gone from the door', async () => !(await host.panel.isVisible('#door')));
await host.panel.click('#peopleList button[aria-label="Remove Zoe from the room"]'); await wait(500);
check((await raw.evaluate(async () => (await call({ ticket: mine.ticket })).got.map((m) => m.t).join())) === 'waiting', 'whoever was removed has no place to come back to');
await raw.close();

/* ----- leaving on purpose, and not coming back ----- */
await kim.panel.click('#leave');
await until('whoever leaves is gone at once', async () => (await host.chat()).includes('Kim left') && !(await host.people()).some((p) => p.startsWith('Kim')), 3000);
lou.crash();
await until('somebody who crashed is waited for', async () => (await host.people()).some((p) => p.startsWith('Lou') && p.includes('Reconnecting')), 25000);
await until('but not for ever', async () => (await host.chat()).includes('Lou left') && !(await host.people()).some((p) => p.startsWith('Lou')), 40000);
await w.end();
