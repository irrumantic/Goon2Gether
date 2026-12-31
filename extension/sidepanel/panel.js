/* The side panel only shows the room and passes clicks on. Closing it does not end the room.
   Everything that comes from other people is written with textContent, never as HTML. */
import { RIGHTS, cleanSettings } from '../shared/settings.js';
import { DEFAULT_SITES } from '../shared/sites.js';
import { accessPattern, pageKey, parseVideoUrl } from '../shared/urls.js';
import { HOW_TO, RUNNING, isAutomatic, known, look, markSeen, waiting } from '../updates.js';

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
  if (focused) [...box.querySelectorAll('button, input, summary')].find((b) => b.ariaLabel === focused)?.focus();   // the same button, made anew
}
function tick(text, checked, onChange, label = text) {
  const row = el('label', null, 'tick'), box = el('input');
  box.type = 'checkbox'; box.checked = checked; box.ariaLabel = label;
  box.addEventListener('change', () => onChange(box.checked));
  row.append(box, text);
  return row;
}
const capital = (t) => t[0].toUpperCase() + t.slice(1);
/** What a room can be set to, as boxes. checked(key) and checked('rights', right) say how they stand, change(...) is told about clicks. */
function options(checked, change, legend) {
  const rights = el('fieldset');
  rights.append(el('legend', legend), ...Object.entries(RIGHTS).map(([right, words]) => tick(capital(words), checked('rights', right), (on) => change('rights', right, on), `${legend} ${words}`)));
  return [rights, tick('Ask me before somebody joins', checked('ask'), (on) => change('ask', null, on)),
    tick('Let people vote for what they may not do', checked('votes'), (on) => change('votes', null, on))];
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
  $('tabCard').hidden = !can('add') || !!link.error || (!!cur && pageKey(link.url) === pageKey(cur.url));
  $('tabText').textContent = front?.title || link.url || '';
  $('playTab').hidden = !can('videos') || !can('add'); $('queueTab').hidden = !can('add');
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

/** May this person do that? The host checks it as well. */
const can = (right) => V.host || V.room?.people.find((p) => p.id === V.me)?.rights?.[right] === true;
const names = (people) => new Intl.ListFormat('en').format(people.map((p) => p.name));

async function refresh() { await checkAccess(); draw(); await lookAtTab(); }

function draw() {
  const inRoom = V.phase === 'in' && V.room;
  if (V.phase !== 'idle') inSettings = false;
  $('start').hidden = V.phase !== 'idle' || inSettings; $('settings').hidden = !inSettings;
  $('openSettings').hidden = V.phase !== 'idle' || inSettings;
  $('connecting').hidden = !['connecting', 'waiting'].includes(V.phase);
  $('connectingText').textContent = V.phase === 'waiting' ? 'Waiting for the host to let you in…' : 'Connecting…';
  $('room').hidden = !inRoom;
  $('error').textContent = V.error ?? ''; $('error').hidden = !V.error;
  if (V.notice || Date.now() > mineUntil) tell(V.notice ?? '');
  if (V.phase === 'idle') { clearChat(); if (shown !== 'videos') select('videos'); }
  if (!inRoom) return;
  const { room: r, host, me, self } = V, cur = r.current, control = can('control'), choose = can('videos');

  $('roomCode').textContent = V.code;
  $('lost').hidden = !V.lost;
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

  const check = r.check, missing = check ? r.people.filter((p) => !p.lost && !check.ready.includes(p.id)) : [], ready = !!check?.ready.includes(me);
  $('check').hidden = !check;
  if (check) {
    $('checkTitle').textContent = ready ? 'Waiting until everybody is ready' : 'Are you ready?';
    $('checkText').textContent = ready ? `Not ready yet: ${names(missing)}.` : 'The video starts when everybody is ready.';
    $('ready').textContent = ready ? 'I need a moment' : 'I\u2019m ready';
    $('ready').classList.toggle('main', !ready);
    $('startNow').hidden = !control;
  }
  $('unread').textContent = V.unread ? `${V.unread} new` : ''; $('unread').hidden = !V.unread;
  $('peopleCount').textContent = r.people.length;
  $('toasts').checked = V.toasts;
  $('noWriting').hidden = can('chat'); $('chatForm').hidden = !can('chat');
  $('noAdding').hidden = can('add'); $('addForm').hidden = !can('add');
  if (host) drawRoomOptions(r);
  $('roomOptions').hidden = !host;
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
  $('nowState').textContent = cur ? MINE[self.phase] ?? STATES[self.phase] ?? '' : choose ? 'Press Play on a video of the queue, or use the ready check to start together.' : 'Somebody else has to start the first video.';
  $('showTab').hidden = !cur || ['closed', 'blocked', 'failed'].includes(self.phase);
  $('reopen').hidden = !['left', 'closed', 'failed'].includes(self.phase);
  $('next').hidden = !choose || !(cur || r.queue.length);
  $('ask').hidden = !control || !(cur || r.queue.length) || !!check || r.people.filter((p) => !p.lost).length < 2;
  drawVotes(r, cur && !check);
  $('ask').title = cur ? 'Pause until everybody is ready' : 'Open the first video for everybody and start when all are ready';

  $('queueEmpty').hidden = r.queue.length > 0;
  list('queueList', r.queue.map((i) => ({ ...i, open: access.get(i.site) !== false, choose })), (i) => {
    const li = el('li'), row = el('div', null, 'row'), n = nameOf(i);
    li.append(el('p', n), el('p', `${i.site}, added by ${i.byName}`, 'dim'), row);
    if (choose) row.append(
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
  const state = (p) => { const s = STATES[p.phase] ?? ''; return p.lost ? 'Reconnecting' : !check ? s : (check.ready.includes(p.id) ? 'Ready' : 'Not ready yet') + (trouble.includes(p.phase) ? `. ${s}` : ''); };
  list('peopleList', r.people.map((p) => ({ id: p.id, n: p.name, h: p.id === r.hostId, y: p.id === me, s: state(p), rights: p.rights, admin: host && p.id !== me })), (p) => {
    const li = el('li', null, 'row spread'), who = el('div'), id = p.id;
    const not = p.h || p.admin ? [] : Object.entries(RIGHTS).filter(([right]) => !p.rights?.[right]).map(([, words]) => words);
    who.append(el('span', p.n + (p.h ? ' (host)' : '') + (p.y ? ' (you)' : '')), el('br'), el('span', p.s + (not.length ? `${p.s && '. '}Cannot ${new Intl.ListFormat('en', { type: 'disjunction' }).format(not)}` : ''), 'dim'));
    li.append(who);
    if (!p.admin) return li;
    const more = el('details'), title = el('summary', `Can ${Object.values(p.rights).every(Boolean) ? 'do everything' : Object.values(p.rights).some(Boolean) ? 'do some things' : 'only watch'}`);
    title.ariaLabel = `What ${p.n} can do`; more.open = unfolded.has(id);
    more.addEventListener('toggle', () => (more.open ? unfolded.add(id) : unfolded.delete(id)));
    more.append(title, ...Object.entries(RIGHTS).map(([right, words]) => tick(capital(words), p.rights[right], (on) => room({ t: 'right', id, right, on }), `${p.n} can ${words}`)));
    li.append(button('Remove', `Remove ${p.n} from the room`, () => room({ t: 'kick', id })), more);
    return li;
  });
}
const unfolded = new Set();   // people whose rights are on show

/** Host: the same boxes as before creating a room. One is half filled if not everybody has the right. */
function drawRoomOptions(r) {
  const box = $('roomOptions');
  if (!box.childElementCount) box.append(...options(() => false, (key, right, on) => room(right ? { t: 'rightAll', right, on } : { t: 'set', key, on }), 'Everybody can'));
  const guests = r.people.filter((p) => p.id !== r.hostId), boxes = [...box.querySelectorAll('input')];
  const states = [...Object.keys(RIGHTS).map((right) => [r.settings.rights[right], ...guests.map((p) => p.rights[right])]), [r.settings.ask], [r.settings.votes]];
  for (const [i, all] of states.entries()) { boxes[i].checked = all.every(Boolean); boxes[i].indeterminate = all.some(Boolean) && !all.every(Boolean); }
}

/** Votes: buttons for people who may not do it themselves, the count for everybody. */
function drawVotes(r, possible) {
  const v = r.votes, stands = (kind) => `${v[kind].count} of ${v[kind].needed}`;
  const kind = r.people.find((p) => p.id === r.hostId)?.phase === 'paused' ? 'play' : 'pause';
  const buttons = [['voteSkip', 'skip', 'videos', 'skip'], ['votePause', kind, 'control', kind === 'play' ? 'go on' : 'pause']];
  for (const [id, k, right, words] of buttons) {
    $(id).hidden = !v || !possible || can(right);
    if ($(id).hidden) continue;
    const mine = v[k].by.includes(V.me);
    $(id).textContent = mine ? `Take back my vote to ${words}` : `Vote to ${words}`;
    $(id).onclick = () => room({ t: 'vote', kind: k, on: !mine });
  }
  const said = !v || !possible ? [] : [['skip', 'skip'], ['pause', 'pause'], ['play', 'go on']].filter(([k]) => v[k].count).map(([k, words]) => `to ${words}: ${stands(k)}`);
  $('voteText').textContent = said.length ? `Votes ${said.join(', ')}` : ''; $('voteText').hidden = !said.length;
}

/* ---------- settings ---------- */

let inSettings = false;
let usual = cleanSettings();  // what every new room starts with
let custom = null;            // other settings, only for the next room
const set = (s, key, right, on) => { if (right) s.rights[right] = on; else s[key] = on; };
const reader = (s) => (key, right) => (right ? s.rights[right] : s[key]);

function drawDefaults() {
  $('defaultOptions').replaceChildren(...options(reader(usual), (...change) => { set(usual, ...change); chrome.storage.local.set({ roomDefaults: usual }); }, 'People who join can'));
}
function showCustom(on) {
  custom = on ? structuredClone(usual) : null;
  $('customize').ariaExpanded = String(on); $('custom').hidden = !on;
  $('customOptions').replaceChildren(...(on ? options(reader(custom), (...change) => set(custom, ...change), 'People who join can') : []));
}
$('customize').addEventListener('click', () => showCustom(!custom));
$('openSettings').addEventListener('click', () => { inSettings = true; showCustom(false); drawShortcuts(); draw(); $('closeSettings').focus(); });
$('closeSettings').addEventListener('click', () => { inSettings = false; draw(); $('openSettings').focus(); });
// settings of this person, not of the room. The same box can be in more than one place
for (const box of document.querySelectorAll('[data-setting]')) box.addEventListener('change', () => { chrome.storage.local.set({ [box.dataset.setting]: box.checked }); room({ t: box.dataset.setting, on: box.checked }); });
async function drawShortcuts() {
  $('shortcuts').replaceChildren(...(await chrome.commands.getAll()).filter((c) => c.description).map((c) => { const li = el('li'); li.append(el('span', c.description), el('kbd', c.shortcut || 'not set')); return li; }));
}
$('changeShortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
async function loadSettings() {
  const { roomDefaults, askJoin, toasts } = await chrome.storage.local.get({ roomDefaults: null, askJoin: true, toasts: true });
  const now = cleanSettings(roomDefaults ?? { ask: askJoin });   // askJoin: how versions before 0.6 kept it
  if (JSON.stringify(now) !== JSON.stringify(usual) || !$('defaultOptions').childElementCount) { usual = now; drawDefaults(); }   // not after our own click, which would lose the focus
  for (const box of document.querySelectorAll('[data-setting=toasts]')) box.checked = toasts;
}
chrome.storage.onChanged.addListener((c) => { if (c.roomDefaults || c.toasts) loadSettings(); });      // perhaps from another window

/* ---------- clicks ---------- */

async function enter(msg) {
  // signal is only set by tests and by people with their own PeerJS server
  const { signal, toasts } = await chrome.storage.local.get(['signal', 'toasts']);
  await chrome.storage.local.set({ name: msg.name });
  const r = await send('background', { t: 'startRoom' });
  if (!r?.ok) { V = { phase: 'idle', error: 'The room could not be started. ' + (r?.error ?? '') }; return draw(); }
  attach();
  await room({ ...msg, signal, toasts });
  showCustom(false);
}
$('createForm').addEventListener('submit', (e) => { e.preventDefault(); enter({ t: 'create', name: $('name').value.trim(), settings: custom ?? usual }); });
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
$('chatForm').addEventListener('submit', (e) => { e.preventDefault(); if ($('message').value.trim()) room({ t: 'say', text: $('message').value }); e.target.reset(); });
$('next').addEventListener('click', () => room({ t: 'next', id: V.room.current?.id ?? null }));
$('reopen').addEventListener('click', () => room({ t: 'reopen' }));
$('showTab').addEventListener('click', () => send('background', { t: 'showTab' }));
$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(V.code);
  $('copy').textContent = 'Copied'; setTimeout(() => { $('copy').textContent = 'Copy'; }, 1500);
});

/* ---------- new versions: only on the first screen, because starting one ends the room ---------- */

const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });
async function drawUpdates() {
  const { found, at } = await known(), ready = await waiting();
  $('news').hidden = !found && !ready;
  $('newsTitle').textContent = `Version ${ready ?? found} is ${ready ? 'in the folder' : 'out'}`;
  $('newsText').textContent = ready ? 'Restart Goon2Gether to use it. This panel closes; open it again afterwards.' : `You have version ${RUNNING}. Everybody in a room needs the same one.`;
  $('newsButton').textContent = ready ? 'Restart' : 'How to update';
  $('newsButton').onclick = () => (ready ? chrome.runtime.reload() : chrome.tabs.create({ url: HOW_TO }));
  $('updateText').textContent = `Version ${RUNNING}. ${!found && at ? `It was the newest on ${day.format(at)}.` : ''}`;
  $('checkUpdates').checked = await isAutomatic();
  if (found && !$('start').hidden) { await markSeen(found); send('background', { t: 'badge', count: 0 }); }
}
$('checkUpdate').addEventListener('click', async () => {
  $('updateText').textContent = 'Checking…';
  try { await look(); await drawUpdates(); } catch (e) { $('updateText').textContent = `That did not work. ${e.message}`; }
});
$('checkUpdates').addEventListener('change', (e) => chrome.storage.local.set({ checkUpdates: e.target.checked }));
chrome.storage.onChanged.addListener((c) => { if (c.update || c.checkUpdates) drawUpdates(); });

/* ---------- start ---------- */

function attach() {
  if (port) return;
  port = chrome.runtime.connect({ name: 'panel' });
  port.onDisconnect.addListener(() => { port = null; });
}
chrome.runtime.onMessage.addListener((m) => {
  if (m?.to !== 'panel') return;
  if (m.line) return addLine(m.line);
  const ended = m.view.phase === 'idle' && V.phase !== 'idle';
  V = m.view;
  if (ended) drawUpdates();
  if (V.phase !== 'idle') attach();                              // the room may have been started from another window
  refresh();
});
$('siteList').textContent = DEFAULT_SITES.join(', ');
$('name').value = (await chrome.storage.local.get('name')).name ?? '';
$('name').addEventListener('change', (e) => chrome.storage.local.set({ name: e.target.value.trim() }));   // also without entering a room
await loadSettings();
if ((await send('background', { t: 'hasRoom' }))?.open) { attach(); V = (await room({ t: 'view' })) ?? V; V.chat?.forEach(addLine); }
await refresh();
await drawUpdates();
