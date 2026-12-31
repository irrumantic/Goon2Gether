/* Service worker: everything that needs chrome.tabs, chrome.scripting or chrome.permissions.
   Chrome stops it after about 30 s without work, so it keeps nothing in variables: the room lives in the offscreen
   document, and the little this file has to remember is in chrome.storage.session. */
import { accessPattern, pageKey } from './shared/urls.js';
import { isAutomatic, look, unseen } from './updates.js';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

const PLAYER = ['content/drift.js', 'content/overlay.js', 'content/player.js'];
const getWatch = async () => (await chrome.storage.session.get('watch')).watch ?? null;
const setWatch = (watch) => chrome.storage.session.set({ watch });
const toRoom = (msg) => chrome.runtime.sendMessage({ to: 'room', ...msg }).catch(() => {});   // no room is open: nothing to tell

async function hasRoom() {
  return (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0;
}

let starting = null;   // only guards two calls at the same moment
async function startRoom() {
  if (await hasRoom()) return;
  starting ??= chrome.offscreen.createDocument({
    url: 'offscreen/room.html', reasons: ['WEB_RTC'],
    justification: 'Keeps the peer-to-peer connection of the room open while the video plays.',
  }).finally(() => { starting = null; });
  await starting;
}

/** Shows a video of the queue in the watch tab. Never opens a site the user has not allowed.
    tabId: a tab in which the user already has this video open. It becomes the watch tab, without loading the page again. */
async function openVideo({ url, site, tabId }) {
  if (!(await chrome.permissions.contains({ origins: [accessPattern(site)] }))) return { access: false };
  const open = tabId != null && await chrome.tabs.get(tabId).catch(() => null);
  if (open?.url && pageKey(open.url) === pageKey(url)) {
    await setWatch({ tabId });
    await inject(tabId);
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => globalThis.__goon2gether?.wake() });
    return { access: true };
  }
  const watch = await getWatch();
  let tab = null;
  if (watch) tab = await chrome.tabs.update(watch.tabId, { url }).catch(() => null);   // the tab may be closed by now
  tab ??= await chrome.tabs.create({ url });
  await setWatch({ tabId: tab.id });
  return { access: true };
}

/** Puts the player script into the watch tab, and only there. A script that is already at work there ignores this. */
async function inject(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: PLAYER });
  } catch {
    // the page is still changing, or it is on a site without access; the next event of the tab tries again
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if (!change.status) return;
  if ((await getWatch())?.tabId === tabId) await inject(tabId);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  if ((await getWatch())?.tabId !== tabId) return;
  await setWatch(null);
  await toRoom({ t: 'tabClosed' });
});

chrome.permissions.onAdded.addListener(() => toRoom({ t: 'accessChanged' }));

/* ---------- new versions ---------- */

async function checkForUpdate() {
  if (!(await isAutomatic())) return;
  try { await look(); } catch (e) { console.warn('No news about updates:', e.message); return; }    // no network, for example; the next alarm tries again
  if (!(await hasRoom())) await badge(0);
}
const everyThreeHours = () => chrome.alarms.create('update', { periodInMinutes: 180 });
for (const start of [chrome.runtime.onInstalled, chrome.runtime.onStartup]) start.addListener(() => { everyThreeHours(); checkForUpdate(); });
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === 'update') checkForUpdate(); });

/** On the extension's icon. In a room, how much waits for the user while the panel is closed: messages, people at the door,
    links to approve. If there is nothing, whether there is a new version. */
async function badge(count) {
  const text = count > 0 ? String(Math.min(count, 99)) : (await isAutomatic()) && (await unseen()) ? 'NEW' : '';
  await chrome.action.setBadgeBackgroundColor({ color: '#6d28d9' });
  await chrome.action.setBadgeText({ text });
}

/* ---------- keyboard shortcuts. The user can change them on chrome://extensions/shortcuts ---------- */

chrome.commands.onCommand.addListener(async (name) => {
  if (!(await hasRoom())) return;
  if (name === 'write') await showTab();             // the box is drawn there
  await toRoom({ t: 'command', name });
});
/** Brings the watch tab to the front. */
async function showTab() {
  const watch = await getWatch(), tab = watch && await chrome.tabs.update(watch.tabId, { active: true }).catch(() => null);
  if (tab) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  return { shown: !!tab };
}

const handlers = {
  startRoom: async () => { await startRoom(); return { ok: true }; },
  hasRoom: async () => ({ open: await hasRoom() }),
  openVideo,
  showTab,
  badge: async ({ count }) => { await badge(count); return { ok: true }; },
  endRoom: async () => {
    await setWatch(null);
    await badge(0);
    if (await hasRoom()) await chrome.offscreen.closeDocument();
    return { ok: true };
  },
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.to !== 'background' || !Object.hasOwn(handlers, msg.t)) return;
  (async () => {
    try { reply(await handlers[msg.t](msg)); } catch (e) { reply({ error: e.message }); }
  })();
  return true;
});
