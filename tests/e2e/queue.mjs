/* The shared queue: who may add what, what the host decides, and how it moves on. */
import { check, until, wait, world } from './harness.mjs';
const w = await world();
const [host, gus, kim] = await Promise.all([w.person('Hanna'), w.person('Gus'), w.person('Kim')]);
const code = await host.create();
await Promise.all([gus.join(code), kim.join(code)]);
await until('three people are in the room', async () => (await kim.people()).length === 3);

check((await kim.view()).room.people.every((p) => /^(host|p[0-9a-f]{8})$/.test(p.id)), 'the room does not give away the connection ids of the guests');
await gus.add('https://www.youtube.com/watch?v=one&len=short');
await until('a guest adds from a listed site without asking', async () => (await kim.queue()).length === 1);
check(await kim.panel.$eval('#url', (e) => !e.matches(':user-invalid')) && await gus.panel.$eval('#url', (e) => e.value === '' && !e.matches(':user-invalid')), 'the form is empty and unmarked after adding');
await gus.add('https://videos.example.com/watch?v=two&len=short');
await until('a link from another site reaches the host for approval', async () => (await host.pending()).length === 1);
check((await gus.pending()).length === 1 && (await gus.panel.textContent('#pendingList')).includes('Withdraw'), 'its sender sees that it is waiting');
check((await kim.pending()).length === 0 && (await host.queue()).length === 1, 'it is not in the queue yet, and not shown to the others');

// a guest with a changed extension sends what only the host may do, and what the host has taken from everybody
await host.everybody('control the video', 'choose the videos'); await host.panel.click('#videosTab');
await until('without control there are no buttons for the queue', async () => !(await gus.panel.$('#queueList button:text("Play")')) && !!(await gus.panel.$('#queueList button:text("Remove")')));
const id = (await host.view()).room.pending[0].id;
await gus.panel.evaluate((id) => { for (const t of ['approve', 'play', 'next', 'move']) chrome.runtime.sendMessage({ to: 'room', t, id, wholeSite: true }); }, id);
const raw = await gus.ctx.newPage();                       // the same, straight onto the wire
await raw.goto(gus.panel.url());
await raw.addScriptTag({ url: '/vendor/peerjs.min.js' });
await raw.evaluate(async ({ code, id }) => {
  const { signal } = await chrome.storage.local.get('signal'), { delay, jitter, ...server } = signal;
  const p = new Peer(server); await new Promise((r) => p.on('open', r));
  const c = p.connect('goon2gether-' + code.replace(/ /g, ''), { reliable: true }); await new Promise((r) => c.on('open', r));
  c.send('{"t":"add","url":"https://www.youtube.com/watch?v=stranger"}');            // before saying hello
  c.send(JSON.stringify({ t: 'hello', v: 4, name: '<img src=x onerror=alert(1)>' }));
  for (const t of ['approve', 'play', 'next', 'move', 'deny', 'ask', 'startNow', 'steer', 'right', 'rightAll', 'set', 'kick', 'admit', 'room', 'sync', 'constructor']) c.send(JSON.stringify({ t, id, on: true, wholeSite: true, step: 1, playing: false }));
  c.send('not json'); c.send({ t: 'next' }); c.send('null');
  await new Promise((r) => setTimeout(r, 800));
  c.send('{"t":"end"}');                                                                // a goodbye; otherwise the place is kept for a while
  await new Promise((r) => setTimeout(r, 300));
  p.destroy();
}, { code, id });
await raw.close();
await wait(300);
const v = (await host.view()).room;
check(v.pending.length === 1 && v.queue.length === 1 && !v.current && !v.approvedSites.length && !v.settings.rights.control && v.people.filter((p) => p.rights.control).length === 1, 'guests cannot approve, play, skip or reorder, not even with forged messages');
await until('the stranger is gone again', async () => (await host.people()).length === 3);

await host.everybody('control the video', 'choose the videos'); await host.panel.click('#videosTab');
await host.panel.click('#pendingList button:text("Decline")');
await until('a declined link disappears and its sender is told', async () => !(await gus.pending()).length && (await gus.panel.textContent('#notice')).includes('did not approve'));
await gus.add('https://videos.example.com/watch?v=two&len=short');
await until('it can be asked for again', async () => (await host.pending()).length === 1);
await host.panel.click('#pendingList button:text("Add video")');
await until('an approved link joins the queue', async () => (await kim.queue()).length === 2);
await kim.add('https://videos.example.com/watch?v=three');
await until('approving one video does not approve the site', async () => (await host.pending()).length === 1);
await host.panel.click('#pendingList button:text("Allow site")');
await until('approving the site adds the video', async () => (await gus.queue()).length === 3);
await kim.add('https://videos.example.com/watch?v=four');
await until('and lets the next one through', async () => (await gus.queue()).length === 4 && !(await host.pending()).length);
await host.add('https://another.example.net/watch?v=five');
await until('the host adds from any site', async () => (await gus.queue()).length === 5);
await gus.add('javascript:alert(1)');
check(await gus.panel.$eval('#url', (e) => !e.validity.valid), 'a link that is not a web address is refused in the form');
check(!(await kim.panel.$('#queueList li:first-child button:text("Remove")')) && !!(await gus.panel.$('#queueList li:first-child button:text("Remove")')), 'guests can only remove their own videos');

await host.panel.click('#queueList li:nth-child(5) button:text("↑")');
await until('the host changes the order', async () => (await kim.queue())[3]?.includes('five'));

await host.panel.click('#queueList li:first-child button:text("Play")');
await until('the first video opens for everybody', async () => [host, gus, kim].every((p) => p.tab()?.url().includes('v=one')) && !(await kim.video((e) => e.paused)), 20000);
await until('its title appears', async () => (await kim.panel.textContent('#nowText')).includes('Video one on www.youtube.com'));
await until('at its end the next one follows, on another site', async () => [host, gus, kim].every((p) => p.tab()?.url().includes('videos.example.com/watch?v=two')), 25000);
await until('and plays for everybody', async () => (await Promise.all([host, gus, kim].map((p) => p.video((e) => !e.paused && e.currentTime > 0.3)))).every(Boolean));
check(host.ctx.pages().filter((p) => p.url().startsWith('https:')).length === 1, 'the room uses one tab, not one for each video');
await host.panel.click('#next');
await until('the host skips', async () => kim.tab()?.url().includes('v=three'));

await kim.add('https://www.youtube.com/watch?v=six&advert=1');
await until('a video with an advert is queued', async () => (await host.queue()).some((q) => q.includes('six')));
await host.panel.click('#queueList li:has-text("six") button:text("Play")');
await until('the advert ends and the video itself begins', async () => host.tab()?.url().includes('v=six') && host.video((v) => document.title.includes('after the advert') && v.currentTime > 3), 25000);
check(host.tab().url().includes('v=six') && kim.tab().url().includes('v=six'), 'the end of an advert is not taken for the end of the video');
await w.end();
