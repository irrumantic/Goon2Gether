/* What happens when somebody does not simply sit and watch. */
import { check, compare, show, until, wait, world } from './harness.mjs';
const w = await world();
const [host, gus, kim] = await Promise.all([w.person('Hanna'), w.person('Gus'), w.person('Kim', { access: ['*://*.youtube.com/*'] })]);
await gus.join('aaaa-bbbb-cccc');
await until('a wrong code is explained', async () => (await gus.panel.textContent('#error')).includes('No room with that code'));
const code = await host.create();
await Promise.all([gus.join(code.toUpperCase().replace(/ /g, '  ')), kim.join(code)]);
await until('capital letters and spaces in the code do not matter', async () => (await host.people()).length === 3);
await host.add('https://www.youtube.com/watch?v=one');
await until('the video is queued', async () => (await host.queue()).length === 1);
await host.panel.click('#queueList button:text("Play")');
// sound: asking the page anything counts as a click for Chrome, so this part only looks at the side panels
await until('everybody watches', async () => (await host.people()).filter((p) => p.includes('In sync')).length === 3, 20000);
await until('without a click the video starts muted instead of not at all', async () => (await host.people()).some((p) => p.includes('Kim') && p.includes('sound off')));
await until('and the person is told how to get sound', async () => (await kim.panel.textContent('#nowState')).includes('Click for sound'));
check(await kim.video((v) => v.muted && !v.paused), 'the page agrees');
await kim.press('Click for sound');
await until('one click brings the sound', async () => kim.video((v) => !v.muted && !v.paused));

// a guest without control stops for themselves
await host.panel.click('#peopleTab');
await host.panel.click('#peopleList input[aria-label="Gus can control the video"]');
await until('the host takes control from Gus', async () => (await gus.panel.textContent('#notice')).includes('turned off your control'));
await host.panel.click('#videosTab');
await wait(1200);
await gus.key('k');
await until('they can still pause for themselves', async () => (await gus.video((v) => v.paused)) && (await host.people()).some((p) => p.includes('Gus') && p.includes('Paused for themselves')));
await wait(2500);
check((await gus.video((v) => v.paused)) && !(await host.video((v) => v.paused)), 'the extension leaves them alone, and nobody else stops');
await gus.key('k');
await wait(3500);
let from = Date.now(); await wait(2500);
let c = compare(await host.samples(), await gus.samples(), from, Date.now());
check(c.max < 0.25, 'pressing play brings them back in step', show(c));

// somebody walks away
await gus.video(() => history.pushState({}, '', '/watch?v=recommended'));
await until('leaving the video page is noticed', async () => (await host.people()).some((p) => p.includes('Gus') && p.includes('Left the video page')));
await gus.panel.click('#reopen');
await until('one click opens the video again', async () => gus.tab()?.url().includes('v=one') && (await gus.video((v) => !v.paused)), 20000);
await gus.tab().close();
await until('closing the tab is noticed', async () => (await host.people()).some((p) => p.includes('Gus') && p.includes('Closed the video tab')));
await gus.panel.click('#reopen');
await until('and can be undone', async () => gus.tab() && gus.video((v) => !v.paused), 20000);

// a site one person has not allowed
await host.add('https://films.example.org/watch?v=two');
await until('the next video is queued', async () => (await kim.queue()).length === 1);
check((await kim.panel.textContent('#queueList')).includes('Allow films.example.org') && !(await gus.panel.textContent('#queueList')).includes('Allow'), 'whoever has not allowed the site sees it before the video starts');
await host.panel.click('#next');
await until('the others move on', async () => gus.tab()?.url().includes('films.example.org') && (await gus.video((v) => !v.paused)), 20000);
await until('the site does not open without permission', async () => (await kim.panel.isVisible('#blocked')) && !kim.tab().url().includes('films'));
check((await kim.panel.textContent('#blocked')).includes('films.example.org/watch?v=two'), 'the person sees the whole link before allowing it');
await until('the others see why', async () => (await host.people()).some((p) => p.includes('Kim') && p.includes('Has not allowed this site')));

await kim.panel.click('#leave');
await until('somebody leaves', async () => (await host.people()).length === 2 && kim.panel.isVisible('#start'));
await host.panel.click('#leave');
await until('the room ends with its host', async () => (await gus.panel.textContent('#error')).includes('closed the room') && gus.panel.isVisible('#start'));
await until('nothing keeps running afterwards', async () => !(await host.panel.evaluate(() => chrome.runtime.sendMessage({ to: 'background', t: 'hasRoom' }))).open);
await w.end();
