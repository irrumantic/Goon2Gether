/* How a room is set, what people may do, and votes. */
import { check, until, wait, world } from './harness.mjs';
const w = await world();
const [host, gus, kim, lou] = await Promise.all([w.person('Hanna', { ask: true }), w.person('Gus'), w.person('Kim'), w.person('Lou')]);
const all = [host, gus, kim, lou], guests = [gus, kim, lou];
const usual = (words) => `#defaultOptions input[aria-label="${words}"]`, custom = (words) => `#customOptions input[aria-label="${words}"]`;
const states = (...p) => Promise.all(p.map((x) => x.video((v) => ({ paused: v.paused, at: v.currentTime }))));

/* ----- settings ----- */
check(await host.panel.isVisible('#start') && !(await host.panel.isVisible('#custom')), 'creating a room stays one click');
await host.panel.fill('#name', 'Johanna'); await host.panel.press('#name', 'Tab');
await host.panel.click('#openSettings');
await host.panel.click(usual('People who join can control the video'));
await host.panel.click(usual('People who join can choose the videos'));
await host.closePanel(); await host.openPanel();
check((await host.panel.inputValue('#name')) === 'Johanna', 'the name is remembered, even without a room');
await host.panel.click('#openSettings');
check(!(await host.panel.isChecked(usual('People who join can control the video'))) && (await host.panel.isChecked(usual('People who join can write in the chat'))), 'and so is what every room starts with');
await host.panel.click('#closeSettings');
await host.panel.click('#customize');
check(!(await host.panel.isChecked(custom('People who join can control the video'))) && (await host.panel.isChecked(custom('Ask me before somebody joins'))), 'customizing one room begins with the usual settings');
await host.panel.click(custom('Ask me before somebody joins'));
await host.panel.click(custom('People who join can add videos'));
const code = await host.create();
await Promise.all(guests.map((p) => p.join(code)));
await until('the room has its own settings: nobody is asked', async () => (await host.people()).length === 4);
await until('and people start with its rights', async () => (await gus.panel.isVisible('#noAdding')) && !(await gus.panel.isVisible('#addForm')) && !(await gus.panel.isVisible('#next')) && (await gus.panel.isVisible('#playTab')) === false);
check((await kim.panel.textContent('#peopleList')).includes('Cannot control the video, choose the videos, or add videos'), 'everybody sees what somebody may not do');
await gus.say('Hello'); await until('what is allowed works', async () => (await kim.chat()).some((t) => t.includes('Hello')));
await host.everybody('write in the chat');
await until('a right can be taken in the room', async () => (await gus.panel.isVisible('#noWriting')) && !(await gus.panel.isVisible('#chatForm')));
await gus.panel.evaluate(() => { for (const m of [{ t: 'say', text: 'smuggled' }, { t: 'add', url: 'https://www.youtube.com/watch?v=smuggled' }, { t: 'next', id: null }, { t: 'vote', kind: 'constructor', on: true }]) chrome.runtime.sendMessage({ to: 'room', ...m }); });
await wait(600);
check(!(await host.chat()).some((t) => t.includes('smuggled')) && !(await host.queue()).length, 'also against a changed extension');
await host.everybody('write in the chat');

/* ----- votes ----- */
await host.panel.click('#videosTab');
await host.add('https://www.youtube.com/watch?v=one'); await host.add('https://www.youtube.com/watch?v=two'); await host.add('https://www.youtube.com/watch?v=three');
await until('three videos', async () => (await gus.queue()).length === 3);
await host.panel.click('#queueList li:first-child button:text("Play")');
await until('the first one plays', async () => all.every((p) => p.tab()) && (await states(...all)).every((s) => !s.paused && s.at > 0.5), 25000);
await gus.panel.click('#videosTab');
check((await gus.panel.isVisible('#voteSkip')) && (await gus.panel.isVisible('#votePause')) && !(await host.panel.isVisible('#voteSkip')), 'whoever may not do it can vote, the host does not need to');
await gus.panel.click('#voteSkip');
await until('everybody sees how it stands', async () => (await host.panel.textContent('#voteText')) === 'Votes to skip: 1 of 3' && (await kim.chat()).includes('Gus voted to skip this video: 1 of 3'));
await gus.panel.click('#voteSkip');
await until('a vote can be taken back', async () => !(await host.panel.isVisible('#voteText')) && (await gus.panel.textContent('#voteSkip')) === 'Vote to skip');
await kim.panel.click('#videosTab');
await gus.panel.click('#votePause'); await kim.panel.click('#votePause');
await wait(800);
check((await states(...all)).every((s) => !s.paused), 'two of four are not enough');
await lou.panel.click('#votePause');
await until('three of four pause for everybody', async () => (await states(...all)).every((s) => s.paused));
await until('and are asked whether to go on', async () => (await gus.panel.textContent('#votePause')) === 'Vote to go on');
for (const p of guests) await p.panel.click('#votePause');
await until('which works as well', async () => (await states(...all)).every((s) => !s.paused));
for (const p of guests) await p.panel.click('#voteSkip');
await until('and they skip the video', async () => all.every((p) => p.tab()?.url().includes('v=two')) && (await host.queue()).length === 1, 20000);
await host.right('Gus', 'choose the videos');
await until('whoever gets the right has the button instead of the vote', async () => (await gus.panel.isVisible('#next')) && !(await gus.panel.isVisible('#voteSkip')));
await host.panel.click('#roomOptions input[aria-label="Let people vote for what they may not do"]');
await until('the host can do without votes', async () => !(await kim.panel.isVisible('#voteSkip')) && !(await kim.panel.isVisible('#votePause')));

await w.end();
