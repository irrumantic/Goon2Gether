/* Keeps an extension up to date that does not come from the Chrome Web Store. Chrome does not do that, but it lets the user give
   the extension access to the folder it was loaded from. New files are written there, and the extension loads itself again.
   Used by the service worker, which does it unasked, and by the pages, where the user can. */
import { cleanRelease, isNewer } from '../shared/release.js';
import { SOURCE } from './source.js';

const { name: NAME, version: RUNNING } = chrome.runtime.getManifest();
export const DOWNLOAD = SOURCE && `https://github.com/${SOURCE}`;
export { RUNNING };

/* ---------- the folder. Only IndexedDB can keep access to one ---------- */

const open = () => new Promise((done, fail) => {
  const q = indexedDB.open('update', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('kept');
  q.onsuccess = () => done(q.result); q.onerror = () => fail(q.error);
});
async function kept(mode, use) {
  const db = await open();
  try {
    return await new Promise((done, fail) => { const q = use(db.transaction('kept', mode).objectStore('kept')); q.onsuccess = () => done(q.result); q.onerror = () => fail(q.error); });
  } finally { db.close(); }
}
export const getFolder = () => kept('readonly', (s) => s.get('folder'));
export const keepFolder = (folder) => kept('readwrite', (s) => s.put(folder, 'folder'));

async function write(folder, path, text) {
  const parts = path.split('/'), file = parts.pop();
  for (const p of parts) folder = await folder.getDirectoryHandle(p, { create: true });
  const w = await (await folder.getFileHandle(file, { create: true })).createWritable();
  await w.write(text);
  await w.close();                                   // only now does the new text replace the old one
}

/** Is this the folder Chrome loaded this extension from? A file put there has to appear inside the extension. */
export async function isOurs(folder) {
  const file = 'folder-check.txt', text = crypto.randomUUID();
  try { await folder.getFileHandle('manifest.json'); } catch { return false; }          // leave other folders untouched
  await write(folder, file, text);
  try { return (await (await fetch(chrome.runtime.getURL(file), { cache: 'no-store' })).text()) === text; } catch { return false; } finally { await folder.removeEntry(file).catch(() => {}); }
}

/* ---------- new versions ---------- */

/** 'off': this copy has no source. 'none': no folder chosen. Otherwise what Chrome says: 'granted', 'prompt' or 'denied'. */
export async function access() {
  if (!SOURCE) return 'off';
  const folder = await getFolder();
  return folder ? folder.queryPermission({ mode: 'readwrite' }) : 'none';
}

/** Looks for a newer version. Returns it, or null if there is none. */
export async function look() {
  if (!SOURCE) return null;
  const r = await fetch(`https://raw.githubusercontent.com/${SOURCE}/main/update.json`, { cache: 'no-cache', credentials: 'omit' });
  if (!r.ok) throw new Error(`The download failed (${r.status}).`);
  const release = cleanRelease(await r.json(), NAME);
  if (!release) throw new Error('The new version is damaged and was not used.');
  const found = isNewer(release.version, RUNNING) ? release : null;
  await chrome.storage.local.set({ update: { found: found?.version ?? null, at: Date.now() } });
  return found;
}

/** Writes the new version and starts it. The manifest goes last: until then Chrome still sees the old version. */
export async function install({ files }) {
  const folder = await getFolder();
  for (const [path, text] of files) if (path !== 'manifest.json') await write(folder, path, text);
  await write(folder, 'manifest.json', files.find(([path]) => path === 'manifest.json')[1]);
  chrome.runtime.reload();
}
