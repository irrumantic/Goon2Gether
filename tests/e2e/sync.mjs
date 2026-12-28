/* Do two people see the same moment, over a slow and uneven line? MINUTES=10 makes it the long run;
   ALONE=7 lets the host wait that many minutes before anybody joins (Chrome slows down hidden pages after five). */
import { check, compare, show, until, wait, world } from './harness.mjs';
const MINUTES = Number(process.env.MINUTES ?? 0);
const ALONE = Number(process.env.ALONE ?? 0);
const w = await world({ delay: 100, jitter: 120 });
const [host, guest] = await Promise.all([w.person('Hanna'), w.person('Gus', { skew: -7000 })]);
const code = await host.create();
await wait(ALONE * 60000);
await guest.join(code);
await until('the guest is in the room', async () => (await host.people()).length === 2 && (await guest.people()).length === 2);
await host.add('https://www.youtube.com/watch?v=first');
await until('the video is in both queues', async () => (await guest.queue()).length === 1);
await host.panel.click('#queueList button');
await until('both videos play', async () => (await host.video((v) => !v.paused)) && (await guest.video((v) => !v.paused)), 25000);

const measure = async (text, settle, watch) => {
  await wait(settle * 1000); const from = Date.now(); await wait(watch * 1000);
  const c = compare(await host.samples(), await guest.samples(), from, Date.now());
  check(c.n > watch * 5 && c.max < 0.25, text, show(c));
};
await measure('in step after the start', 5, MINUTES ? MINUTES * 60 : 8);
if (!MINUTES) {
  await host.video((v) => { v.currentTime = 300; });
  await measure('in step after a jump of the host', 5, 5);
  await guest.video((v) => { v.currentTime += 40; });                // their own jump must not be mistaken for one of ours
  await measure('a guest who jumps away is brought back', 5, 4);
  await host.video((v) => v.pause());
  await wait(1500);
  const [a, b] = await Promise.all([host.video((v) => [v.paused, v.currentTime]), guest.video((v) => [v.paused, v.currentTime])]);
  check(a[0] && b[0] && Math.abs(a[1] - b[1]) < 0.12, 'a pause stops both at the same picture', `${((b[1] - a[1]) * 1000).toFixed(0)} ms apart`);
  await host.video((v) => { v.playbackRate = 1.5; return v.play(); });
  await measure('in step at 1.5x speed', 4, 5);
  await guest.video((v) => { v.currentTime += 40; });
  await measure('and at that speed too', 5, 4);
  const late = await w.person('Lara', { skew: 90000 });
  await late.join(await host.panel.textContent('#roomCode'));
  await until('somebody who joins later gets the video too', async () => late.tab() && late.video((v) => !v.paused), 20000);
  await wait(5000); const from = Date.now(); await wait(4000);
  const c = compare(await host.samples(), await late.samples(), from, Date.now());
  check(c.max < 0.25, 'the late guest is in step', show(c));
}
await w.end();
