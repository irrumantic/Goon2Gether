/* The side panel only shows the room and passes clicks on. Closing it does not end the room.
   Everything that comes from other people is written with textContent, never as HTML. */
import { DEFAULT_SITES } from '../shared/sites.js';
import { isNewer } from '../shared/release.js';
import { accessPattern, pageKey, parseVideoUrl } from '../shared/urls.js';
import { DOWNLOAD, RUNNING, access as updateAccess, install, look } from '../update/updater.js';

const $ = (id) => document.getElementById(id);
const send = (to, msg) => chrome.runtime.sendMessage({ to, ...msg }).catch(() => null);
const room = (msg) => send('room', msg);

const STATES = {
  idle: 'Nothing playing', loading: 'Loading', sync: 'In sync', catching: 'Catching up', muted: 'In sync, sound off', paused: 'Paused',
  away: 'Paused for themselves', left: 'Left the video page', closed: 'Closed the video tab', blocked: 'Has not allowed this site yet', failed: 'Could not open the video',
};
const MINE = {
  away: 'You paused only for yourself. Press play in the video to catch up.', left: 'You left the page of the video.',
  closed: 'You closed the tab of the video.', muted: 'In sync. Click "Click for sound" in the video tab to hear it.', failed: 'The video could not be opened.',
};
let V = { phase: 'idle' };
const access = new Map();     // site -> has the user allowed it?
let port = null;              // tells the room that the panel is open

function el(tag, text, cls) { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
function button(text, label, onClick, cls = 'small') {
  const b = el('button', text, cls); b.type = 'button'; b.ariaLabel = label; b.title = label; b.addEventListener('click', onClick); return b;
}
/** Rebuilds a list only when its content changed, so that a click or the keyboard focus never lands on a vanished button. */
function list(id, items, make) {
  const box = $(id), key = JSON.stringify(items);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const focused = box.contains(document.activeElement) ? document.activeElement.ariaLabel : null;
  box.replaceChildren(...items.map(make));
  if (focused) [...box.querySelectorAll('button, input')].find((b) => b.ariaLabel === focused)?.focus();   // the same button, made anew
}
const nameOf = (i) => i.title || i.url.replace(/^https?:\/\/(www\.)?/, '');

/* ---------- site permissions. All sites are allowed at installation, but people can limit that in Chrome's settings. Chrome only
   shows its question directly after a click, so nothing may be awaited before it ---------- */

const ALL_SITES = ['*://*/*'];
async function checkAccess() {
  $('sites').hidden = await chrome.permissions.contains({ origins: ALL_SITES });
  const sites = new Set([V.room?.current, ...(V.room?.queue ?? [])].filter(Boolean).map((i) => i.site));
  for (const s of sites) access.set(s, await chrome.permissions.contains({ origins: [accessPattern(s)] }));
}
function allow(origins) { chrome.permissions.request({ origins }).catch((e) => tell(e.message)); }
function tell(text) { $('notice').textContent = text; $('notice').hidden = !text; }
let mineUntil = 0;            // a message of the panel itself stays for a while, although the room keeps sending news
function tellMine(text) { mineUntil = Date.now() + 8000; tell(text); }
chrome.permissions.onAdded.addListener(refresh);
chrome.permissions.onRemoved.addListener(refresh);

/* ---------- the open tab: adding what is on screen without copying its link ---------- */

let front = null;             // the tab in front of this window
async function lookAtTab() {
  [front = null] = await chrome.tabs.query({ active: true, currentWindow: true });
  drawTab();
}
chrome.tabs.onActivated.addListener(lookAtTab);
chrome.tabs.onUpdated.addListener((id) => { if (id === front?.id) lookAtTab(); });

function drawTab() {
  // Chrome keeps the address of its own pages, and of sites that are not allowed, to itself
  const cur = V.room?.current, link = parseVideoUrl(front?.url);
  $('tabCard').hidden = !!link.error || (!!cur && pageKey(link.url) === pageKey(cur.url));
  $('tabText').textContent = front?.title || link.url || '';
  $('playTab').hidden = !can();
}

/** The largest video of a tab, false if there is none, or null if its site is not allowed. */
async function videoIn(tabId) {
  const look = () => [...document.querySelectorAll('video')].map((v) => { const r = v.getBoundingClientRect(); return { area: r.width * r.height, pos: v.currentTime }; })
    .filter((v) => v.area >= 20000).sort((a, b) => b.area - a.area)[0] ?? null;
  try {
    const found = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: look });
    return found.map((f) => f.result).filter(Boolean).sort((a, b) => b.area - a.area)[0] ?? false;
  } catch { return null; }
}

async function useTab(now) {
  const { id: tabId, url } = front, link = parseVideoUrl(url);
  if (link.error) return tellMine(link.error);
  const video = await videoIn(tabId);
  if (video === false) return tellMine('There is no video on the open page. If you can see one, add its link below.');
  room({ t: 'add', url: link.url, tabId, now, pos: video?.pos });
}
$('playTab').addEventListener('click', () => useTab(true));
$('queueTab').addEventListener('click', () => useTab(false));

/* ---------- tabs of the panel ---------- */

const tabs = ['videos', 'chat', 'people'].map((n) => ({ n, tab: $(n + 'Tab'), panel: $(n + 'Panel') }));
let shown = 'videos';
function select(name, focus = false) {
  shown = name;
  for (const { n, tab, panel } of tabs) {
    tab.ariaSelected = String(n === name); tab.tabIndex = n === name ? 0 : -1; panel.hidden = n !== name;
    if (focus && n === name) tab.focus();
  }
  document.body.classList.toggle('chatting', name === 'chat');
  if (name === 'chat') { atEnd = true; stay(); seen(); }
}
for (const [i, { n, tab }] of tabs.entries()) {
  tab.addEventListener('click', () => select(n));
  tab.addEventListener('keydown', (e) => {
    const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); select(tabs[to].n, true);
  });
}

/* ---------- chat ---------- */

const lines = new Set();      // ids of the messages on screen
const clock = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function seen() { if (V.unread) room({ t: 'seen' }); }
function addLine(l) {
  if (lines.has(l.id)) return;
  lines.add(l.id);
  const log = $('log');
  const p = el('p', null, l.kind === 'chat' ? 'line' : 'line dim');
  if (l.kind === 'chat') p.append(el('strong', l.by === V.me ? 'You' : l.name + (l.by === V.room?.hostId ? ' (host)' : '')), ' ', el('time', clock.format(l.at), 'dim'), el('br'));
  p.append(l.kind === 'event' && l.name ? `${l.name} ${l.text}` : l.text);
  log.append(p);
  if (l.by === V.me) atEnd = true;
  stay();
}
/* The newest message stays in view, also when a card above takes some of the height. Whoever is reading further up is left alone. */
let atEnd = true;
function stay() { if (atEnd) $('log').scrollTop = $('log').scrollHeight; }
$('log').addEventListener('scroll', (e) => { atEnd = e.target.scrollHeight - e.target.scrollTop - e.target.clientHeight < 60; });
new ResizeObserver(stay).observe($('log'));
function clearChat() { if (lines.size) { lines.clear(); $('log').replaceChildren(); } }

/* ---------- drawing ---------- */

/** May this person control the video for everybody? */
const can = () => V.host || V.room?.people.find((p) => p.id === V.me)?.control === true;
const names = (people) => new Intl.ListFormat('en').format(people.map((p) => p.name));

async function refresh() { await checkAccess(); draw(); await lookAtTab(); }

function draw() {
  const inRoom = V.phase === 'in' && V.room;
  $('start').hidden = V.phase !== 'idle';
  $('connecting').hidden = !['connecting', 'waiting'].includes(V.phase);
  $('connectingText').textContent = V.phase === 'waiting' ? 'Waiting for the host to let you in…' : 'Connecting…';
  $('room').hidden = !inRoom;
  $('error').textContent = V.error ?? ''; $('error').hidden = !V.error;
  if (V.notice || Date.now() > mineUntil) tell(V.notice ?? '');
  if (V.phase === 'idle') { clearChat(); if (shown !== 'videos') select('videos'); }
  if (!inRoom) return;
  const { room: r, host, me, self } = V, cur = r.current, may = can();

  $('roomCode').textContent = V.code;
  $('blocked').hidden = !V.blocked;
  $('blockedSite').textContent = V.blocked ?? '';
  $('blockedUrl').textContent = V.blocked ? cur?.url ?? '' : '';

  $('door').hidden = !r.waiting?.length;
  list('waitingList', r.waiting ?? [], (p) => {
    const li = el('li'), row = el('div', null, 'row');
    li.append(el('p', p.name), row);
    row.append(button('Let in', `Let ${p.name} in`, () => room({ t: 'admit', id: p.id }), 'main'), button('Decline', `Do not let ${p.name} in`, () => room({ t: 'reject', id: p.id }), ''));
    return li;
  });

  const check = r.check, missing = check ? r.people.filter((p) => !check.ready.includes(p.id)) : [], ready = !!check?.ready.includes(me);
  $('check').hidden = !check;
  if (check) {
    $('checkTitle').textContent = ready ? 'Waiting until everybody is ready' : 'Are you ready?';
    $('checkText').textContent = ready ? `Not ready yet: ${names(missing)}.` : 'The video starts when everybody is ready.';
    $('ready').textContent = ready ? 'I need a moment' : 'I\u2019m ready';
    $('ready').classList.toggle('main', !ready);
    $('startNow').hidden = !may;
  }
  $('unread').textContent = V.unread ? `${V.unread} new` : ''; $('unread').hidden = !V.unread;
  $('peopleCount').textContent = r.people.length;
  $('toasts').checked = V.toasts;
  $('askJoinRow').hidden = $('controlAllRow').hidden = !host; $('askJoin').checked = !!r.askJoin;
  const control = [r.openControl, ...r.people.filter((p) => p.id !== r.hostId).map((p) => p.control)];
  $('controlAll').checked = control.every(Boolean); $('controlAll').indeterminate = control.some(Boolean) && !control.every(Boolean);
  if (shown === 'chat') seen();

  const waiting = host ? r.pending : r.pending.filter((i) => i.by === me);
  $('approvals').hidden = !waiting.length;
  list('pendingList', waiting, (i) => {
    const li = el('li'), row = el('div', null, 'row');
    li.append(el('p', host ? `${i.byName} wants to add a video from ${i.site}` : `Your link from ${i.site}`), el('p', i.url, 'url'), row);
    if (host) row.append(
      button('Add video', 'Add this video to the queue', () => room({ t: 'approve', id: i.id }), 'main'),
      button('Allow site in this room', `Add it, and stop asking about ${i.site} in this room`, () => room({ t: 'approve', id: i.id, wholeSite: true }), ''),
      button('Decline', 'Do not add this video', () => room({ t: 'deny', id: i.id }), ''));
    else row.append(button('Withdraw', 'Take this link back', () => room({ t: 'withdraw', id: i.id }), ''));
    return li;
  });

  $('nowText').textContent = cur ? nameOf(cur) : 'Nothing yet.';
  $('nowUrl').textContent = cur?.title ? cur.url : '';
  $('nowState').textContent = cur ? MINE[self.phase] ?? STATES[self.phase] ?? '' : may ? 'Press Play on a video of the queue, or use the ready check to start together.' : 'Somebody else has to start the first video.';
  $('showTab').hidden = !cur || ['closed', 'blocked', 'failed'].includes(self.phase);
  $('reopen').hidden = !['left', 'closed', 'failed'].includes(self.phase);
  $('next').hidden = !may || !(cur || r.queue.length);
  $('ask').hidden = $('next').hidden || !!check || r.people.length < 2;
  $('ask').title = cur ? 'Pause until everybody is ready' : 'Open the first video for everybody and start when all are ready';

  $('queueEmpty').hidden = r.queue.length > 0;
  list('queueList', r.queue.map((i) => ({ ...i, open: access.get(i.site) !== false, may })), (i) => {
    const li = el('li'), row = el('div', null, 'row'), n = nameOf(i);
    li.append(el('p', n), el('p', `${i.site}, added by ${i.byName}`, 'dim'), row);
    if (may) row.append(
      button('Play', `Play ${n}`, () => room({ t: 'play', id: i.id })),
      button('↑', `Move ${n} up`, () => room({ t: 'move', id: i.id, step: -1 })),
      button('↓', `Move ${n} down`, () => room({ t: 'move', id: i.id, step: 1 })));
    if (!i.open) row.append(button(`Allow ${i.site}`, `Allow ${i.site} now, so that the video opens without a stop`, () => allow([accessPattern(i.site)])));
    if (host || i.by === me) row.append(button('Remove', `Remove ${n}`, () => room({ t: 'remove', id: i.id })));
    return li;
  });
  $('urlHelp').textContent = host ? 'Any site works. You decide about links of others from sites that are not on the list.'
    : 'Links from sites that are not on the list go to the host for approval first.';

  const trouble = ['loading', 'left', 'closed', 'blocked', 'failed'];   // during a ready check only this is worth knowing
  const state = (p) => { const s = STATES[p.phase] ?? ''; return !check ? s : (check.ready.includes(p.id) ? 'Ready' : 'Not ready yet') + (trouble.includes(p.phase) ? `. ${s}` : ''); };
  list('peopleList', r.people.map((p) => ({ id: p.id, n: p.name, h: p.id === r.hostId, y: p.id === me, s: state(p), c: p.control, admin: host && p.id !== me })), (p) => {
    const li = el('li', null, 'row spread');
    const who = el('div'), id = p.id;
    who.append(el('span', p.n + (p.h ? ' (host)' : '') + (p.y ? ' (you)' : '')), el('br'), el('span', p.s + (p.c || p.admin ? '' : (p.s && '. ') + 'Cannot control the video'), 'dim'));
    li.append(who);
    if (!p.admin) return li;
    const label = el('label', null, 'tick'), box = el('input');
    box.type = 'checkbox'; box.checked = p.c; box.ariaLabel = `${p.n} can control the video`;
    box.addEventListener('change', () => room({ t: 'control', id, on: box.checked }));
    label.append(box, 'Can control the video');
    li.append(button('Remove', `Remove ${p.n} from the room`, () => room({ t: 'kick', id })), label);
    return li;
  });
}

/* ---------- clicks ---------- */

async function enter(msg) {
  // signal is only set by tests and by people with their own PeerJS server
  const { signal, askJoin, toasts } = await chrome.storage.local.get(['signal', 'askJoin', 'toasts']);
  await chrome.storage.local.set({ name: msg.name });
  const r = await send('background', { t: 'startRoom' });
  if (!r?.ok) { V = { phase: 'idle', error: 'The room could not be started. ' + (r?.error ?? '') }; return draw(); }
  attach();
  await room({ ...msg, signal, askJoin, toasts });
}
$('createForm').addEventListener('submit', (e) => { e.preventDefault(); enter({ t: 'create', name: $('name').value.trim() }); });
$('joinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!$('name').reportValidity()) return;                       // the field belongs to the other form, but both need it
  enter({ t: 'join', name: $('name').value.trim(), code: $('code').value });
});
$('addForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('url'), link = parseVideoUrl(input.value);
  if (link.error) { input.setCustomValidity(link.error); input.reportValidity(); return; }
  room({ t: 'add', url: link.url });
  e.target.reset();                                              // unlike value = '', this does not leave the empty field marked as wrong
});
$('url').addEventListener('input', (e) => e.target.setCustomValidity(''));
$('allowSites').addEventListener('click', () => allow(ALL_SITES));
$('allowBlocked').addEventListener('click', () => allow([accessPattern(V.blocked)]));
$('leave').addEventListener('click', () => room({ t: 'leave' }));
$('giveUp').addEventListener('click', () => room({ t: 'leave' }));
$('ask').addEventListener('click', () => room({ t: 'ask' }));
$('ready').addEventListener('click', () => room({ t: 'ready', on: !V.room.check?.ready.includes(V.me) }));
$('startNow').addEventListener('click', () => room({ t: 'startNow' }));
$('controlAll').addEventListener('change', (e) => room({ t: 'controlAll', on: e.target.checked }));
$('chatForm').addEventListener('submit', (e) => { e.preventDefault(); if ($('message').value.trim()) room({ t: 'say', text: $('message').value }); e.target.reset(); });
for (const id of ['toasts', 'askJoin']) $(id).addEventListener('change', (e) => { chrome.storage.local.set({ [id]: e.target.checked }); room({ t: id, on: e.target.checked }); });
$('next').addEventListener('click', () => room({ t: 'next', id: V.room.current?.id ?? null }));
$('reopen').addEventListener('click', () => room({ t: 'reopen' }));
$('showTab').addEventListener('click', () => send('background', { t: 'showTab' }));
$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(V.code);
  $('copy').textContent = 'Copied'; setTimeout(() => { $('copy').textContent = 'Copy'; }, 1500);
});

/* ---------- updates: only on the first screen, because a new version ends the room ---------- */

let updating = false;
const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });
async function drawUpdates() {
  if (updating) return;
  const { update } = await chrome.storage.local.get('update'), { folderChosen } = await chrome.storage.session.get('folderChosen');
  const state = await updateAccess(), found = update?.found && isNewer(update.found, RUNNING) ? update.found : null;
  const ready = state === 'granted', half = state === 'prompt' && !folderChosen;
  $('updateText').textContent = `Version ${RUNNING}. ` + (state === 'off' ? '' : found ? `Version ${found} is out.` : ready ? `Updates itself.${update?.at ? ` This was the newest version on ${day.format(update.at)}.` : ''}`
    : folderChosen ? 'Close Chrome and open it again to finish setting up the updates.' : half ? 'One step is left until it updates itself.' : '');
  const [text, act] = found && ready ? ['Update now', updateNow] : half ? ['Finish', setUp] : state === 'none' ? ['Let it update itself', setUp] : ready ? ['Look for updates', lookNow] : [];
  $('updateButton').hidden = !text; $('updateButton').textContent = text ?? ''; $('updateButton').onclick = act ?? null;
}
const setUp = () => chrome.tabs.create({ url: chrome.runtime.getURL('update/update.html') });
async function lookNow() {
  $('updateText').textContent = 'Looking…';
  try { await look(); await drawUpdates(); } catch (e) { $('updateText').textContent = e.message; }
}
async function updateNow() {
  updating = true;
  $('updateButton').hidden = true; $('updateText').textContent = 'Updating. This panel closes; open it again afterwards.';
  try { await install(await look()); } catch (e) { $('updateText').textContent = `The update did not work: ${e.message} You can download it from ${DOWNLOAD}`; }
}
chrome.storage.onChanged.addListener((c) => { if (c.update || c.folderChosen) drawUpdates(); });

/* ---------- start ---------- */

function attach() {
  if (port) return;
  port = chrome.runtime.connect({ name: 'panel' });
  port.onDisconnect.addListener(() => { port = null; });
}
chrome.runtime.onMessage.addListener((m) => {
  if (m?.to !== 'panel') return;
  if (m.line) return addLine(m.line);
  V = m.view;
  if (V.phase !== 'idle') attach();                              // the room may have been started from another window
  refresh();
});
$('siteList').textContent = DEFAULT_SITES.join(', ');
$('name').value = (await chrome.storage.local.get('name')).name ?? '';
if ((await send('background', { t: 'hasRoom' }))?.open) { attach(); V = (await room({ t: 'view' })) ?? V; V.chat?.forEach(addLine); }
await refresh();
await drawUpdates();
