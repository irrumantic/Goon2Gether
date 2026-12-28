/* New versions: when they are looked for, checked, written and started. No script can answer Chrome's question about a folder, so
   the browser's private file system stands in for the folder of the extension. Try the real one by hand after changes to update/. */
import { check, until, wait, world } from './harness.mjs';
const w = await world();
const [host, gus] = await Promise.all([w.person('Hanna', { updates: true }), w.person('Gus')]);
const button = '#updateButton', text = () => host.panel.textContent('#updateText');
const worker = () => host.ctx.serviceWorkers().at(-1);
const ring = () => worker().evaluate(() => chrome.alarms.create('update', { when: Date.now() }));     // instead of waiting for hours
const written = () => host.panel.evaluate(async () => { const out = []; for await (const [name] of (await navigator.storage.getDirectory()).entries()) out.push(name); return out.sort().join(); });
const running = await host.panel.evaluate(() => chrome.runtime.getManifest().version);
const release = (version, files = {}) => ({ version, files: { 'manifest.json': JSON.stringify({ name: 'Goon2Gether', version }), 'shared/new.js': '// new', ...files } });

check((await gus.panel.textContent('#updateText')).startsWith('Version ') && !(await gus.panel.isVisible(button)), 'a copy made from the source does not talk about updates');
check((await worker().evaluate(() => chrome.alarms.get('update')))?.periodInMinutes === 180, 'it looks every three hours');
check((await host.panel.textContent(button)) === 'Let it update itself', 'a published copy offers to update itself');
const setUp = host.ctx.waitForEvent('page');
await host.panel.click(button);
const page = await setUp;
await until('the page for that starts with the folder', () => page.isVisible('#step1'));
await page.close();

w.served.release = release('99.0.0');
await ring();
await until('without a folder, the panel at least says that there is something new', async () => (await text()).includes('Version 99.0.0 is out'));

await host.panel.evaluate(async () => { const m = await import('/update/updater.js'); await m.keepFolder(await navigator.storage.getDirectory()); });
await host.panel.reload();
await until('with a folder it offers to do it now', async () => (await host.panel.textContent(button)) === 'Update now');
w.served.release = release(running);
await host.panel.evaluate(() => chrome.storage.local.remove('update'));
await until('or to look', async () => (await host.panel.textContent(button)) === 'Look for updates');
await host.panel.click(button);
await until('the same version is not new', async () => (await text()).includes('This was the newest version on'));

for (const [what, bad] of [['a path that leads out of the folder', release('99.0.0', { '../outside.js': 'x' })], ['another extension', release('99.0.0', { 'manifest.json': '{"name":"Other","version":"99.0.0"}' })], ['nonsense', { hello: 1 }]]) {
  w.served.release = bad;
  await host.panel.click(button);
  await until(`${what} is refused`, async () => (await text()).includes('damaged'));
}
w.served.release = null;
await host.panel.click(button);
await until('a missing download is explained', async () => (await text()).includes('failed (404)'));
check((await written()) === '', 'nothing has been written so far');

/* ----- never while it is in use ----- */
w.served.release = release('99.0.0');
const code = await host.create();
await gus.join(code);
await until('two people are in the room', async () => (await host.people()).length === 2);
await host.closePanel();
await ring(); await wait(1500);
check((await gus.people()).length === 2, 'a new version does not end the room');
await host.openPanel();
check((await written()) === '', 'and is not written meanwhile');
await host.panel.click('#leave');
await until('the room is over', async () => !(await host.panel.evaluate(() => chrome.runtime.sendMessage({ to: 'background', t: 'hasRoom' }))).open);
await ring(); await wait(1500);
check((await written()) === '', 'the panel is not closed under the hands of its user either');
await until('but says what is new', async () => (await text()).includes('Version 99.0.0 is out'));

/* ----- and then it happens ----- */
const settings = await host.ctx.newPage();
await settings.goto('chrome://extensions');
await settings.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));   // as with everybody who has loaded it by hand
await host.closePanel();
const again = host.ctx.waitForEvent('serviceworker', { timeout: 15000 }).catch(() => null);
await ring();
check(!!(await again), 'with nothing open, the new version starts by itself');
await wait(500);
await host.openPanel();
check((await written()) === 'manifest.json,shared', 'its files are in the folder', await written());
check(await host.panel.evaluate(async () => (await (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shared')).getFileHandle('new.js')).getFile()).text())) === '// new', 'with their content');
await w.end();
