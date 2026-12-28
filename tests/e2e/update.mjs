/* New versions: looking for them, telling the user, and starting one that has been put into the folder. */
import fs from 'node:fs';
import path from 'node:path';
import { check, until, wait, world } from './harness.mjs';
const w = await world();
const [host, gus] = await Promise.all([w.person('Hanna'), w.person('Gus')]);
const worker = () => host.ctx.serviceWorkers().at(-1), text = () => host.panel.textContent('#updateText');
const ring = async () => { await worker().evaluate(() => chrome.alarms.create('update', { when: Date.now(), periodInMinutes: 180 })); await wait(1200); };     // instead of waiting for hours
const news = async (t) => (await host.panel.isVisible('#news')) && (await host.panel.textContent('#news')).includes(t);
const running = w.served.version;

check((await worker().evaluate(() => chrome.alarms.get('update')))?.periodInMinutes === 180, 'it looks every three hours');
await until('it has looked at the start already, without being asked', async () => (await text()).includes('It was the newest on'));
check(!(await host.panel.isVisible('#news')) && (await host.badge()) === '' && (await host.panel.isChecked('#checkUpdates')), 'nothing new, nothing to see');

/* ----- something new ----- */
await host.closePanel();
w.served.version = '99.0.0';
await ring();
check((await host.badge()) === 'NEW', 'a new version shows on the icon');
await host.openPanel();
await until('the panel says which one, and how to get it', async () => (await news('Version 99.0.0 is out')) && (await news('You have version ' + running)) && (await host.panel.textContent('#newsButton')) === 'How to update');
await until('having seen it clears the icon', async () => (await host.badge()) === '');
await ring();
check((await host.badge()) === '', 'and the same version does not come back to it');
const page = host.ctx.waitForEvent('page');
await host.panel.click('#newsButton');
check((await page).url().startsWith('https://github.com/') && (await page).url().endsWith('#updates'), 'the button opens the instructions', (await page).url());
await (await page).close();

/* ----- not in the way of a room ----- */
const code = await host.create();
await gus.join(code);
await until('two people are in the room', async () => (await host.people()).length === 2);
await host.closePanel();
w.served.version = '99.1.0';
await ring();
check((await host.badge()) === '', 'in a room, the icon is there for the room');
await gus.say('Hello');
await until('and counts messages as before', async () => (await host.badge()) === '1');
await host.openPanel();
check(!(await host.panel.isVisible('#news')), 'the panel does not talk about versions meanwhile');
await host.panel.click('#leave');
await until('afterwards it does', () => news('Version 99.1.0 is out'));

/* ----- by hand, and off ----- */
w.served.version = '99.2.0';
await host.panel.click('#checkUpdate');
await until('the button looks at once', () => news('Version 99.2.0 is out'));
for (const [what, answer, says] of [['no answer', null, '(404)'], ['nonsense', '<img src=x>', 'did not answer with a version']]) {
  w.served.version = answer;
  await host.panel.click('#checkUpdate');
  await until(`${what} is explained`, async () => (await text()).includes(says));
}
await host.panel.click('#openSettings'); await host.panel.click('#checkUpdates'); await host.panel.click('#closeSettings');
await wait(200);
await host.closePanel();
w.served.version = '99.3.0';
await ring();
check((await host.badge()) === '', 'whoever turns it off is not told');
await host.openPanel();
check(!(await host.panel.isChecked('#checkUpdates')) && !(await news('99.3.0')), 'that stays so');
await host.panel.click('#checkUpdate');
await until('the button still works', () => news('Version 99.3.0 is out'));

/* ----- after "git pull", or after replacing the folder ----- */
const settings = await host.ctx.newPage();
await settings.goto('chrome://extensions');
await settings.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));   // as with everybody who has loaded it by hand
const manifest = path.join(host.ext, 'manifest.json');
fs.writeFileSync(manifest, JSON.stringify({ ...JSON.parse(fs.readFileSync(manifest)), version: '99.3.0' }));
await host.closePanel(); await host.openPanel();
await until('new files in the folder are noticed', async () => (await news('Version 99.3.0 is in the folder')) && (await host.panel.textContent('#newsButton')) === 'Restart');
const again = host.ctx.waitForEvent('serviceworker', { timeout: 15000 }).catch(() => null);
await host.panel.click('#newsButton').catch(() => {});                   // the panel may be gone before the click is reported
check(!!(await again), 'one click starts them');
await wait(500);
await host.openPanel();
await until('the new version is running, and there is no more news', async () => (await text()).startsWith('Version 99.3.0.') && !(await host.panel.isVisible('#news')));
check((await host.panel.inputValue('#name')) === 'Hanna' && !(await host.panel.isChecked('#checkUpdates')), 'the settings are kept');
await w.end();
