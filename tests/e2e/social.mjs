/* Who gets in, the chat, and starting together. */
import { check, compare, show, until, wait, world } from './harness.mjs';
const w = await world();
const [host, gus, kim] = await Promise.all([w.person('Hanna', { ask: true }), w.person('Gus'), w.person('Kim')]);
const code = await host.create();
const has = async (who, sel, text) => (await who.panel.isVisible(sel)) && (await who.panel.textContent(sel)).includes(text);

/* ----- at the door ----- */
await gus.join(code);
await until('somebody with the code has to wait', () => has(gus, '#connecting', 'Waiting for the host'));
await until('the host is asked', () => has(host, '#door', 'Gus'));

// a stranger with the code and a changed extension: not let in, but connected
const raw = await kim.ctx.newPage();
await raw.goto(kim.panel.url());
await raw.addScriptTag({ url: '/vendor/peerjs.min.js' });
await raw.evaluate(async (code) => {
  const { signal } = await chrome.storage.local.get('signal'), { delay, jitter, ...server } = signal;
  const p = new Peer(server); await new Promise((r) => p.on('open', r));
  window.c = p.connect('goon2gether-' + code.replace(/ /g, ''), { reliable: true }); window.got = [];
  await new Promise((r) => c.on('open', r));
  c.on('data', (d) => { const m = JSON.parse(d); if (m.t !== 'alive') got.push(m); });
  window.tell = (m) => c.send(JSON.stringify(m));
  tell({ t: 'hello', v: 4, name: 'Hanna' });
  for (const m of [{ t: 'say', text: 'let me in' }, { t: 'add', url: 'https://www.youtube.com/watch?v=x' }, { t: 'ready', on: true }, { t: 'admit' }, { t: 'ping', c: 1 }]) tell(m);
}, code);
await until('the stranger waits as well, and cannot take the name of the host', async () => (await host.panel.$$eval('#waitingList li p', (l) => l.map((e) => e.textContent))).join() === 'Gus,Hanna 2');

await host.panel.click('#waitingList li:first-child button:text("Let in")');
await until('the host lets one of them in', async () => (await gus.people()).length === 2 && (await host.people()).length === 2);
await host.say('Between us');
await host.panel.click('#videosTab');
await host.add('https://www.youtube.com/watch?v=one');
await until('those inside get everything', async () => (await gus.chat()).some((t) => t.includes('Between us')) && (await gus.queue()).length === 1);
const got = await raw.evaluate(() => window.got);
check(got.length === 1 && got[0].t === 'waiting', 'the one outside gets nothing of the room and has no say', JSON.stringify(got).slice(0, 200));
check(!(await host.chat()).some((t) => t.includes('let me in')) && !JSON.stringify((await gus.view()).room).includes('Hanna 2'), 'and the other guests do not learn who is waiting');
await host.panel.click('#waitingList button:text("Decline")');
await until('a declined person is told', async () => (await raw.evaluate(() => window.got.at(-1))).text === 'The host did not let you in.' && !(await host.panel.isVisible('#door')));

await kim.join(code);
await until('Kim asks', () => has(host, '#door', 'Kim'));
await kim.panel.click('#giveUp');
await until('and gives up', async () => !(await host.panel.isVisible('#door')) && kim.panel.isVisible('#start'));

/* ----- chat ----- */
await gus.say('<img src=x onerror=alert(1)> hi');
await until('the number of new messages is on the tab', () => has(host, '#unread', '1 new'));
await host.panel.focus('#videosTab');
await host.panel.keyboard.press('ArrowRight');
check((await host.panel.isVisible('#log')) && !(await host.panel.isVisible('#videosPanel')), 'the arrow keys change the tab');
await until('looking at them clears the number', async () => !(await host.panel.isVisible('#unread')));
check((await host.chat()).some((t) => t.startsWith('Gus') && t.includes('<img src=x')) && !(await host.panel.$('#log img')), 'HTML in a message stays text');
check((await gus.chat()).some((t) => t.startsWith('Hanna (host)')) && (await gus.chat()).some((t) => t.startsWith('You')), 'everybody sees who wrote what');

await host.closePanel();
await gus.say('Are you there?');
await kim.join(code);
await until('with the panel closed, the icon counts the message and the person at the door', async () => (await host.badge()) === '2');
await host.openPanel();
await until('opening it clears the icon', async () => (await host.badge()) === '');
await host.panel.click('#chatTab');
check((await host.chat()).some((t) => t.includes('Are you there?')) && (await host.chat()).some((t) => t.includes('Between us')), 'the chat survives closing the panel');
await host.panel.click('#waitingList button:text("Let in")');
await until('Kim is in', async () => (await kim.people()).length === 3);
await kim.panel.click('#chatTab');
check(!(await kim.chat()).some((t) => t.includes('Between us')), 'newcomers do not see what was said before');

/* ----- ready check before the first video ----- */
await gus.panel.setViewportSize({ width: 360, height: 420 });          // small enough for the messages to need scrolling
await host.panel.click('#videosTab');
await host.panel.click('#ask');
await until('everybody is asked, and the page is already open', async () => (await gus.panel.isVisible('#check')) && gus.tab() && kim.tab() && host.tab(), 20000);
await until('the newest message stays in view when the question takes some of the height', () => gus.panel.$eval('#log', (e) => e.scrollHeight > e.clientHeight + 5 && e.scrollHeight - e.scrollTop - e.clientHeight < 5));
await until('the question also stands over the video', async () => (await kim.overlay()).includes('Ready?') && (await host.overlay()).includes('Waiting for Gus and Kim') === false && (await host.overlay()).includes('Waiting for'), 20000);
await wait(2500);
const still = await Promise.all([host, gus, kim].map((p) => p.video((v) => v.paused && v.currentTime < 0.5)));
check(still.every(Boolean), 'nobody\u2019s video starts yet', String(still));
await host.video((v) => { v.play(); });
await wait(600);
check(await host.video((v) => v.paused), 'not even if the page of the host starts it');
await gus.panel.click('#ready');
await until('the host sees who is missing', () => has(host, '#checkText', 'Not ready yet: Kim.'));
check(await gus.video((v) => v.paused), 'one is not enough');
await kim.press('I\u2019m ready');
await until('when the last one is ready, everything starts', async () => (await Promise.all([host, gus, kim].map((p) => p.video((v) => !v.paused && v.currentTime > 0.3)))).every(Boolean));
await until('the question is gone everywhere', async () => !(await host.panel.isVisible('#check')) && !(await kim.panel.isVisible('#check')) && !(await kim.overlay()).includes('eady'));
await wait(3000);
let from = Date.now(); await wait(3000);
let c = compare(await host.samples(), await gus.samples(), from, Date.now());
check(c.max < 0.25, 'in step after starting together', show(c));

/* ----- messages over the video ----- */
await gus.say('What a scene');
await until('a message shows over the video', async () => (await kim.overlay()).includes('Gus') && (await kim.overlay()).includes('What a scene'));
check(!(await gus.overlay()).includes('What a scene'), 'not for the one who wrote it');
check(await kim.video(() => !document.documentElement.outerHTML.includes('What a scene') && !document.documentElement.innerText.includes('What a scene') && [...document.querySelectorAll('*')].every((e) => !e.shadowRoot)), 'the page cannot read it');
await kim.video(() => document.querySelector('#box').requestFullscreen());
await gus.say('Now in fullscreen');
await until('also in fullscreen', async () => (await kim.video(() => !!document.fullscreenElement)) && (await kim.overlay()).includes('Now in fullscreen'));
await kim.video(() => document.exitFullscreen());
await until('messages over the video go away by themselves', async () => !(await kim.overlay()).includes('fullscreen'), 12000);
await kim.panel.click('#toasts');
await wait(200);
await gus.say('Only in the panel');
await until('whoever does not want them there still has the chat', async () => (await kim.chat()).some((t) => t.includes('Only in the panel')));
check(!(await kim.overlay()).includes('Only'), 'and nothing over the video');

/* ----- ready check in the middle ----- */
await host.panel.click('#ask');
await until('a ready check in the middle stops everybody', async () => (await Promise.all([host, gus, kim].map((p) => p.video((v) => v.paused)))).every(Boolean));
await gus.panel.click('#ready');
await wait(500);
await kim.panel.click('#leave');
await until('it does not wait for somebody who leaves', async () => (await Promise.all([host, gus].map((p) => p.video((v) => !v.paused)))).every(Boolean));
await host.panel.click('#ask');
await until('and once more', () => host.video((v) => v.paused));
await host.panel.click('#startNow');
await until('one can start without the others', async () => (await Promise.all([host, gus].map((p) => p.video((v) => !v.paused)))).every(Boolean));

/* ----- limits ----- */
await host.panel.click('#peopleTab');
await host.panel.click('#roomOptions input[aria-label="Ask me before somebody joins"]');
await kim.join(code);
await until('the host can stop asking', async () => (await host.people()).length === 3 && kim.panel.isVisible('#room'));
await kim.panel.evaluate(() => { for (let i = 0; i < 40; i++) chrome.runtime.sendMessage({ to: 'room', t: 'say', text: 'spam ' + i }); });
await until('a flood of messages is stopped', async () => (await kim.panel.textContent('#notice')).includes('Too many messages'));
await wait(500);
check((await host.chat()).filter((t) => t.includes('spam')).length === 6, 'the others only get the first few');
await host.panel.click('#peopleList button[aria-label="Remove Kim from the room"]');
await until('the host can remove somebody', async () => (await host.people()).length === 2 && (await has(kim, '#error', 'removed you')));
check((await gus.chat()).some((t) => t.includes('Kim was removed')), 'and the others are told');
await w.end();
