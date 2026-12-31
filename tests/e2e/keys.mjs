/* Keyboard shortcuts, writing over the video, and pausing from outside the page. */
import { check, until, wait, world } from './harness.mjs';
const w = await world();
const [host, gus, kim] = await Promise.all([w.person('Hanna'), w.person('Gus'), w.person('Kim')]);
const all = [host, gus, kim], states = () => Promise.all(all.map((p) => p.video((v) => ({ paused: v.paused, at: v.currentTime }))));
const ready = async (p) => box(p) && box(p).evaluate(() => document.hasFocus() && document.activeElement.id === 'text');      // can somebody type right away?
const box = (p) => p.tab().frames().find((f) => f.url().endsWith('/content/write.html'));
await host.panel.click('#openSettings');
check((await host.panel.$$eval('#shortcuts li', (l) => l.map((e) => e.textContent))).length === 3 && (await host.panel.textContent('#shortcuts')).includes('Alt+C'), 'the settings show the shortcuts', await host.panel.textContent('#shortcuts'));
await host.panel.click('#closeSettings');
const code = await host.create();
await Promise.all([gus.join(code), kim.join(code)]);
await until('three people are in the room', async () => (await host.people()).length === 3 && (await gus.panel.isVisible('#room')) && kim.panel.isVisible('#room'));
for (const v of ['one', 'two', 'three&strict=1', 'four']) await host.add('https://www.youtube.com/watch?v=' + v);
await until('four videos wait', async () => (await gus.queue()).length === 4);

/* ----- next, and ready ----- */
await gus.shortcut('ready');
await until('a shortcut asks whether everybody is ready', async () => (await kim.panel.isVisible('#check')) && all.every((p) => p.tab()), 20000);
await kim.shortcut('ready'); await host.shortcut('ready');
await until('and answers', async () => (await states()).every((s) => !s.paused && s.at > 0.5), 25000);

/* ----- writing over the video ----- */
await gus.tab().bringToFront();
await gus.video(() => document.querySelector('#box').requestFullscreen());
await gus.video(() => { window.typed.length = 0; });
await gus.shortcut('write');
await until('a box to write in opens over the video, and has the focus', () => ready(gus));
await gus.tab().keyboard.type('kfl hello from fullscreen');
await wait(300);
check((await gus.unasked('JSON.stringify(window.typed)')) === '[]' && (await states()).every((s) => !s.paused), 'the site does not notice what is typed, and its own keys do nothing');
check(await gus.video(() => !!document.fullscreenElement && window.length === 0 && !document.querySelector('iframe')), 'it stays in fullscreen, and the site has no way to the box');
await gus.tab().screenshot({ path: 'tmp/write.png' });
await gus.tab().keyboard.press('Enter');
await until('Enter sends it', async () => (await kim.chat()).some((t) => t.startsWith('Gus') && t.includes('kfl hello from fullscreen')));
await until('and closes the box', async () => !box(gus));
await gus.tab().keyboard.press('k');
await until('afterwards the keys belong to the site again', async () => (await states()).every((s) => s.paused));
await gus.tab().keyboard.press('k');
await until('as before', async () => (await states()).every((s) => !s.paused));
await gus.video(() => document.exitFullscreen()); await wait(300);
await gus.shortcut('write'); await until('the same shortcut opens it', async () => !!box(gus));
await gus.shortcut('write'); await until('and closes it', async () => !box(gus));
await gus.shortcut('write'); await until('it opens once more', () => ready(gus)); await wait(500);
await gus.tab().mouse.click(300, 450); await until('and a click somewhere else closes it as long as it is empty', async () => !box(gus));
const id = new URL(gus.panel.url()).host;
check((await gus.unasked(`fetch('chrome-extension://${id}/content/write.html').then(() => 'found', () => 'nothing')`)) === 'nothing', 'a site cannot find out that the extension is there');

/* ----- from another tab, without the right, and on a strict page ----- */
await kim.panel.bringToFront();
await kim.shortcut('write');
await until('from another tab, the video comes to the front first', () => ready(kim));
await kim.tab().keyboard.press('Escape');
await until('Escape closes it', async () => !box(kim));
await host.right('Kim', 'write in the chat'); await host.right('Kim', 'choose the videos'); await wait(400);
await kim.closePanel();
await kim.shortcut('write');
await until('without the right, the reason shows over the video, because the panel is closed', async () => (await kim.overlay()).includes('cannot write in the chat') && !box(kim));
await kim.shortcut('next');
await until('and Next becomes a vote', async () => (await host.chat()).includes('Kim voted to skip this video: 1 of 2'));
await kim.openPanel();
await gus.shortcut('next');
await until('with the right it goes on', async () => all.every((p) => p.tab()?.url().includes('v=two')) && (await states()).every((s) => !s.paused && s.at > 0.5), 25000);
await gus.shortcut('next');
await until('to a site that allows no frames', async () => all.every((p) => p.tab()?.url().includes('v=three')) && (await states()).every((s) => !s.paused && s.at > 0.5), 25000);
await gus.shortcut('write');
await until('where writing works as well', () => ready(gus), 6000);
await gus.tab().keyboard.type('strict'); await gus.tab().keyboard.press('Enter');
await until('and arrives', async () => (await host.chat()).some((t) => t.includes('strict')));

/* ----- pausing with a media key: for the page, nobody has done anything ----- */
await wait(6000);                                                        // the last touch has to be over
await gus.unasked('v.pause()');
await wait(1200);
check((await gus.unasked('v.paused')) === false && (await host.unasked('v.paused')) === false, 'one pause out of nowhere is undone, it may be the site');
check((await gus.overlay()).includes('pause once more'), 'with a word about it');
await gus.unasked('v.pause()');
await until('a second one is meant, and counts for everybody', async () => (await Promise.all(all.map((p) => p.unasked('v.paused')))).every(Boolean));
await until('and the chat says who it was', async () => (await host.chat()).filter((t) => t === 'Gus paused').length === 2);
await wait(1500);
await gus.video((v) => { v.play(); });                                    // with a media key, Chrome says that somebody is there
await until('going on works at once', async () => (await Promise.all(all.map((p) => p.unasked('v.paused')))).every((x) => x === false));
await w.end();
