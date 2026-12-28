/* Sets up the updates. This is a page in a tab and not part of the side panel, because Chrome shows its questions about files there. */
import { access, getFolder, isOurs, keepFolder } from './updater.js';

const $ = (id) => document.getElementById(id);
function show(id) { for (const s of ['step1', 'between', 'step2', 'done']) $(s).hidden = s !== id; }
function problem(text) { $('problem').textContent = text; $('problem').hidden = !text; }

/** Right after the choice, the access only lasts until this page is closed. Chrome offers to keep it from its next start on. */
const chosenNow = async () => (await chrome.storage.session.get('folderChosen')).folderChosen === true;

async function draw() {
  const state = await access();
  if (state === 'off') { show(null); return problem('This copy was made from the source code. It does not update itself.'); }
  if (state === 'none') return show('step1');
  if (await chosenNow()) return show('between');
  show(state === 'granted' ? 'done' : 'step2');
}

async function choose() {
  problem('');
  let folder;
  try { folder = await showDirectoryPicker({ id: 'extension', mode: 'readwrite' }); } catch (e) {
    if (e.name !== 'AbortError') problem(e.message);
    return;                                          // closed without choosing
  }
  if (!(await isOurs(folder))) return problem(`Chrome did not load Goon2Gether from "${folder.name}". Open chrome://extensions, press Details at Goon2Gether and look at "Source".`);
  await keepFolder(folder);
  await chrome.storage.session.set({ folderChosen: true });
  draw();
}
$('choose').addEventListener('click', choose);
$('other').addEventListener('click', choose);
$('allow').addEventListener('click', async () => {
  problem('');
  const answer = await (await getFolder()).requestPermission({ mode: 'readwrite' });
  if (answer !== 'granted') problem('Without this, Goon2Gether cannot update itself.');
  draw();
});
draw();
