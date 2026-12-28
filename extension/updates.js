/* Looks whether there is a newer version, and says so. It installs nothing: browsers only update extensions from their own store. */
import { isNewer, isVersion } from './shared/version.js';

const PUBLISHED = 'irrumantic/Goon2Gether';
export const HOW_TO = `https://github.com/${PUBLISHED}#updates`;
export const RUNNING = chrome.runtime.getManifest().version;

/** On from the start; the user can turn it off. */
export const isAutomatic = async () => (await chrome.storage.local.get({ checkUpdates: true })).checkUpdates;

/** Asks for the newest version and remembers it. */
export async function look() {
  const r = await fetch(`https://raw.githubusercontent.com/${PUBLISHED}/main/extension/manifest.json`, { cache: 'no-cache', credentials: 'omit' });
  if (!r.ok) throw new Error(`GitHub did not answer as expected (${r.status}).`);
  const { version } = await r.json();
  if (!isVersion(version)) throw new Error('GitHub did not answer with a version.');
  await chrome.storage.local.set({ update: { version, at: Date.now() } });
}

/** What is known: { found: a newer version or null, at: when somebody last looked } */
export async function known() {
  const { update } = await chrome.storage.local.get('update');
  return { found: update && isNewer(update.version, RUNNING) ? update.version : null, at: update?.at ?? null };
}

/** The version in the folder, if it is newer than the one that is running: after "git pull", or after replacing the files. */
export async function waiting() {
  const { version } = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
  return isVersion(version) && isNewer(version, RUNNING) ? version : null;
}

/** A new version that the user has not seen in the panel yet. */
export async function unseen() {
  const { found } = await known(), { seenUpdate } = await chrome.storage.local.get('seenUpdate');
  return found && found !== seenUpdate ? found : null;
}
export const markSeen = (version) => chrome.storage.local.set({ seenUpdate: version });
