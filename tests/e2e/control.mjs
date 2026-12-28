/* Everybody controls the video, and the host decides who does not. Uses real keys and the mouse. */
import { check, compare, show, until, wait, world } from './harness.mjs';
const w = await world({ delay: 60, jitter: 60 });
const [host, gus, kim] = await Promise.all([w.person('Hanna'), w.person('Gus', { skew: 5000 }), w.person('Kim')]);
const all = [host, gus, kim];
const code = await host.create();
check(/^[a-z0-9]{4} [a-z0-9]{4} [a-z0-9]{4}$/.test(code), 'the room code has spaces and no dashes', code);
await Promise.all([gus.join(code.replace(/ /g, '')), kim.join(code.replace(/ /g, '-'))]);
await until('it works without the spaces, and with dashes', async () => (await host.people()).length === 3);
await until('and looks the same for everybody', async () => (await gus.panel.textContent('#roomCode')) === code && (await kim.panel.textContent('#roomCode')) === code);

const state = (p) => p.video((v) => ({ paused: v.paused, at: v.currentTime, rate: v.playbackRate }));
const states = () => Promise.all(all.map(state));
const inStep = async (text, settle = 3500, duration) => {
  await wait(settle); const from = Date.now(); await wait(2000);
  const h = await host.samples(), c = [compare(h, await gus.samples(), from, Date.now(), duration), compare(h, await kim.samples(), from, Date.now(), duration)];
  check(c.every((x) => x.n > 8 && x.max < 0.25), text, c.map(show).join('; '));
};

await host.add('https://www.youtube.com/watch?v=one');
await until('the video is queued', async () => (await gus.queue()).length === 1);
await gus.panel.click('#queueList button:text("Play")');
await until('a guest starts it for everybody', async () => (await states()).every((s) => !s.paused && s.at > 1), 25000);
await inStep('everybody is in step');

/* ----- everybody controls the video ----- */
await gus.key('k');
await until('a guest pauses for everybody', async () => (await states()).every((s) => s.paused));
await until('and everybody can read who it was', async () => (await kim.chat()).includes('Gus paused') && (await kim.overlay()).includes('Gus | paused'));
await wait(3500);
let s = await states();
check(s.every((x) => x.paused) && Math.max(...s.map((x) => x.at)) - Math.min(...s.map((x) => x.at)) < 0.12, 'all stand at the same picture', s.map((x) => x.at.toFixed(2)).join(' '));
await kim.key('k');
await until('another one goes on', async () => (await states()).every((x) => !x.paused));
await inStep('in step afterwards');
let before = (await state(host)).at;
await gus.key('l');
await until('a guest jumps for everybody', async () => (await states()).every((x) => x.at > before + 29));
check((await state(gus)).at < before + 45, 'and is not thrown around');
await inStep('in step after the jump');
await kim.key('f');
await until('a guest changes the speed for everybody', async () => (await state(host)).rate === 1.5);
await inStep('in step at the new speed', 4000);

// dragging: only the place where the mouse is let go counts
before = (await state(host)).at;
const held = await gus.drag(200, 420, 370, () => state(host));
check(!held.paused && Math.abs(held.at - before) < 8, 'while a guest is still dragging, the others keep watching');
await until('when they let go, everybody goes there', async () => { const x = await states(); return x.every((y) => y.at > 380 && y.at < 560 && !y.paused); });
await inStep('in step after dragging', 4500);
check((await kim.chat()).filter((t) => t.startsWith('Gus jumped')).length === 2, 'dragging counts as one jump', (await kim.chat()).filter((t) => t.includes('jumped')).join(', '));

// a double click, as for fullscreen, stops the video for a moment and lets it go on
let told = (await host.chat()).length, since = Date.now();
await gus.tab().mouse.dblclick(300, 150, { delay: 30 });
await wait(2000);
check((await host.chat()).length === told && (await host.samples()).filter(([t]) => t > since).every(([, , still]) => !still), 'a double click on the video does not stop the others');
await gus.tab().mouse.click(300, 150);
await until('a single click does', async () => (await states()).every((x) => x.paused));
await gus.tab().mouse.click(300, 150);
await until('and one more goes on', async () => (await states()).every((x) => !x.paused));

// the extension's own corrections next to a click are not taken for the user's
await kim.tab().bringToFront();
const clicks = (async () => { for (let i = 0; i < 25; i++) { await kim.tab().mouse.click(300, 450); await wait(120); } })();
await wait(300);
await host.video((v) => { v.currentTime = 200; });
await clicks;
check(!(await host.chat()).some((t) => t.startsWith('Kim jumped')) && Math.abs((await state(host)).at - 204) < 6, 'clicking around on the page changes nothing');
await inStep('and stays in step', 2500);
await host.key('k');
await until('what the host does is told as well', async () => (await states()).every((x) => x.paused) && (await gus.chat()).includes('Hanna paused'));
await host.key('k');
await until('and undone', async () => (await states()).every((x) => !x.paused));

/* ----- the host takes control away ----- */
const boxes = ['control the video', 'choose the videos'], box = (words) => `#roomOptions input[aria-label="Everybody can ${words}"]`;
await host.panel.click('#peopleTab');
check((await Promise.all(boxes.map((b) => host.panel.isChecked(box(b))))).every(Boolean), 'at first everybody may do everything');
await host.right('Gus', 'choose the videos');
await host.right('Gus', 'control the video');
await until('the host takes it from one person', async () => (await gus.panel.textContent('#notice')).includes('decided that you cannot control the video'));
check((await Promise.all(boxes.map((b) => host.panel.$eval(box(b), (e) => e.indeterminate)))).every(Boolean), 'the boxes for all show that it is mixed');
check(await host.panel.isVisible('#peopleList input[aria-label="Gus can write in the chat"]'), 'the list of rights stays open while the room goes on');
check(!(await gus.panel.isVisible('#next')) && (await kim.panel.isVisible('#next')), 'their buttons are gone, those of the others stay');
await wait(1200);
before = (await state(host)).at;
await gus.key('l');
await wait(4500);
check((await state(host)).at < before + 15 && Math.abs((await state(gus)).at - (await state(host)).at) < 1, 'their jumps no longer count, and they are brought back');
await kim.key('k');
await until('others still pause for everybody', async () => (await states()).every((x) => x.paused));
await kim.key('k');
await until('and go on', async () => (await states()).every((x) => !x.paused));
await host.everybody(...boxes); await wait(300);                        // mixed -> all
await until('one click gives it to all', async () => (await gus.panel.isVisible('#next')) && (await host.panel.isChecked(box('control the video'))));
await host.everybody(...boxes);
await until('and one takes it from all', async () => !(await gus.panel.isVisible('#next')) && !(await kim.panel.isVisible('#next')));
await kim.panel.click('#leave');
await until('Kim leaves', async () => (await host.people()).length === 2);
await kim.tab().close();
await wait(500);
await kim.join(code);
await until('whoever arrives then has no control either', async () => (await host.people()).length === 3 && (await kim.panel.isVisible('#room')) && !(await kim.panel.isVisible('#next')));
await host.everybody(...boxes);
await until('all have it again', async () => (await kim.panel.isVisible('#next')) && (await gus.panel.isVisible('#next')));

/* ----- two at once ----- */
await host.panel.click('#videosTab');
await gus.add('https://www.youtube.com/watch?v=a'); await gus.add('https://www.youtube.com/watch?v=b');
await until('two videos wait', async () => (await kim.queue()).length === 2 && (await gus.queue()).length === 2);
await Promise.all([gus.panel.click('#next'), kim.panel.click('#next')]);
await until('Next pressed by two people at once skips one video', async () => host.tab()?.url().endsWith('v=a') && (await host.queue()).length === 1);

await w.end();
