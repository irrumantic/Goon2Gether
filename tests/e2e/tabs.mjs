/* Playing what is open in a tab, and players that behave in their own way. Uses real keys and the mouse. */
import { check, compare, show, until, wait, world } from './harness.mjs';
const w = await world({ delay: 60, jitter: 60 });
const [host, gus, kim] = await Promise.all([w.person('Hanna'), w.person('Gus', { skew: 5000 }), w.person('Kim')]);
const all = [host, gus, kim];
const code = await host.create();
await Promise.all([gus.join(code), kim.join(code)]);
await until('three people are in the room', async () => (await host.people()).length === 3 && (await gus.panel.isVisible('#room')) && kim.panel.isVisible('#room'));

const state = (p) => p.video((v) => ({ paused: v.paused, at: v.currentTime, rate: v.playbackRate }));
const states = () => Promise.all(all.map(state));
const inStep = async (text, settle = 3500, duration) => {
  await wait(settle); const from = Date.now(); await wait(2000);
  const h = await host.samples(), c = [compare(h, await gus.samples(), from, Date.now(), duration), compare(h, await kim.samples(), from, Date.now(), duration)];
  check(c.every((x) => x.n > 8 && x.max < 0.25), text, c.map(show).join('; '));
};

/* ----- a guest plays what is open in their tab ----- */
const own = await gus.browse('https://www.youtube.com/watch?v=one');
await own.evaluate(() => { document.querySelector('video').currentTime = 100; });
await until('the panel shows the open tab', async () => (await gus.panel.textContent('#tabText')).includes('Video one on www.youtube.com'));
await gus.panel.click('#playTab');
await until('one click plays it for everybody', async () => (await states()).every((s) => !s.paused && s.at > 99), 25000);
check(gus.ctx.pages().filter((p) => p.url().startsWith('https:')).length === 1 && gus.tab() === own, 'the tab that was open is used, no second one');
check((await states()).every((s) => s.at < 125), 'from where they were');
await until('the card goes away while the room plays that video', async () => !(await gus.panel.isVisible('#tabCard')));
await inStep('everybody is in step');

/* ----- the host goes on to another video in the same tab ----- */
await host.panel.click('#videosTab');
await host.tab().bringToFront();
await host.video(() => { history.pushState({}, '', '/watch?v=recommended'); document.title = 'A recommended video'; });
await until('the panel offers the video somebody clicked', async () => (await host.panel.textContent('#tabText')).includes('A recommended video') && (await host.panel.isVisible('#playTab')));
await host.panel.click('#playTab');
await until('and plays it for all', async () => gus.tab()?.url().includes('v=recommended') && kim.tab()?.url().includes('v=recommended') && (await states()).every((x) => !x.paused), 25000);
check(host.ctx.pages().filter((p) => p.url().startsWith('https:')).length === 1, 'still in one tab');
await inStep('in step', 4000);
/* ----- a video that starts over by itself, as on picture boards ----- */
await kim.add('https://danbooru.donmai.us/posts/7?len=short&loop=1');
await until('the short one is queued', async () => (await kim.queue()).length === 1);
await kim.panel.click('#queueList li:has-text("danbooru") button:text("Play")');
await until('it plays', async () => all.every((p) => p.tab()?.url().includes('danbooru')) && (await states()).every((x) => !x.paused && x.at > 0.3), 25000);
// Chrome's own controls, which hide the clicks from the page
await kim.add('https://www.youtube.com/watch?v=native&controls=1');
await until('a video with the controls of the browser is queued', async () => (await kim.queue()).some((q) => q.includes('native')));
await wait(1500);
let from = Date.now(); await wait(17000);
const h = await host.samples();
for (const p of [gus, kim]) { const c = compare(h, await p.samples(), from, Date.now(), 8); check(c.n > 120 && c.p95 < 0.25, `${p.name} stays in step while it starts over`, show(c)); }
check((await host.view()).room.current.url.includes('danbooru'), 'and it is not taken for the end');

/* ----- the controls of the browser ----- */
await kim.panel.click('#queueList li:has-text("native") button:text("Play")');
await until('the video with the controls of the browser plays', async () => all.every((p) => p.tab()?.url().includes('native')) && (await states()).every((x) => !x.paused && x.at > 1), 25000);
await wait(5500);                                                        // looking at the pages counts as using them for five seconds
await gus.tab().bringToFront(); await gus.tab().mouse.move(30, 300);
await gus.tab().mouse.click(24, 312);
await until('the pause button of the browser pauses for everybody', async () => (await states()).every((x) => x.paused));
await wait(3500);
check((await states()).every((x) => x.paused), 'and it stays that way');
await gus.tab().mouse.click(24, 312);
await until('and its play button goes on', async () => (await states()).every((x) => !x.paused));
await wait(1500);
const before = (await state(host)).at, held = await gus.drag(100, 330, 338, () => state(host));
check(!held.paused && Math.abs(held.at - before) < 8, 'while a guest drags its slider, the others keep watching', JSON.stringify(held));
await until('when they let go, everybody goes there', async () => (await states()).every((x) => x.at > 280 && x.at < 480 && !x.paused));
await inStep('in step after dragging there', 4500);
await gus.drag(330, 200, 338, () => {}, 7000);
await until('also when they hesitate for a while before letting go', async () => (await states()).every((x) => x.at > 190 && x.at < 260 && !x.paused));
await inStep('in step after that', 4500);

/* ----- pages that cannot be added this way ----- */
await gus.browse('https://www.youtube.com/novideo');
await until('a page without a video is shown', async () => (await gus.panel.textContent('#tabText')).includes('No video here'));
await gus.panel.click('#playTab');
await until('but not played', async () => (await gus.panel.textContent('#notice')).includes('There is no video on the open page'));
const lou = await w.person('Lou', { access: ['*://*.youtube.com/*'] });
await lou.join(code);
await until('Lou is in', async () => lou.panel.isVisible('#room'));
await lou.browse('https://films.example.org/watch?v=x');
await until('whoever limits the extension in Chrome is told', async () => (await lou.panel.isVisible('#sites')) && !(await lou.panel.isVisible('#tabCard')));
check(!(await gus.panel.isVisible('#sites')) && !(await gus.panel.isVisible('#blocked')), 'everybody else is never asked about a site');

/* ----- a player from another site inside the page ----- */
await gus.browse('https://films.example.org/watch?v=outer&embed=1');
await until('a page with an embedded player is offered', async () => (await gus.panel.textContent('#tabText')).includes('Embedded'));
await gus.panel.click('#queueTab');
await until('the site is new, so the host is asked', async () => (await host.pending()).length === 1);
await host.panel.click('#pendingList button:text("Add video")');
await until('it is queued', async () => (await host.queue()).some((q) => q.includes('outer')));
await host.panel.click('#queueList li:has-text("outer") button:text("Play")');
const inner = (p) => p.ctx.pages().flatMap((t) => t.frames()).filter((f) => f.url().includes('player.example.net') && f.page().url().includes('outer')).at(-1);
const seenAt = (p) => inner(p).evaluate(() => { const v = document.querySelector('video'); return { at: v.currentTime, still: v.paused }; });
await until('the video inside is found and plays for everybody', async () => (await Promise.all(all.map(seenAt))).every((x) => !x.still && x.at > 1), 25000);
await inner(host).evaluate(() => { document.querySelector('video').currentTime = 240; });
await until('and follows', async () => (await Promise.all(all.map(seenAt))).every((x) => !x.still && x.at > 240));
await w.end();
