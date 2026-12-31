/* The room of this browser. It lives in an offscreen document because the connection must outlast the service worker
   and the side panel. Three partners: the other people (Link), the player in the watch tab (ports) and the side panel. */
import { HostClock, cleanPlayback, describe, positionAt } from '../shared/clock.js';
import { LIMITS, RoomState, VOTE_LASTS, cleanText } from '../shared/room-state.js';
import { RIGHTS } from '../shared/settings.js';
import { pageKey, parseVideoUrl } from '../shared/urls.js';
import { Link, cleanCode, newCode, showCode } from './link.js';

const PROTOCOL = 4;
const HOST = 'host';
const SYNC_EVERY = 2000;      // the host repeats the position at least this often
const SYNC_DRIFT = 0.08;      // ... and at once if it moved away from what was announced
const KEPT = 200;             // messages each browser remembers
const KEEP_PLACE = 180_000;   // how long somebody who has lost the connection can come back, and tries to
const CALL_AGAIN = 2000;

const fresh = (over = {}) => ({
  phase: 'idle',              // idle | connecting | waiting (for the host to let us in) | in
  code: '', me: null, name: '', host: false, link: null,
  state: null,                // the host's RoomState
  /* host: connection id -> id in the room. The room never shows connection ids: with one, a guest could call
     another guest directly and learn their IP address. */
  ids: new Map(),
  tickets: new Map(),         // host: id in the room -> secret with which this person can come back
  gone: new Map(),            // host: id in the room -> timer that gives up on somebody who has lost the connection
  ticket: null,               // guest: our own secret
  lostAt: null,               // guest: since when the connection has been lost
  signal: null, keep: KEEP_PLACE,
  room: null,                 // the latest snapshot, for everybody
  clock: new HostClock(), playback: null, sent: null, sentAt: 0,
  self: { phase: 'idle', drift: null },
  opened: null, landed: null, blocked: null,
  chat: [], unread: 0,
  toasts: true,               // show messages in the watch tab as well?
  shownCheck: 'null',         // the ready check as the player knows it
  may: false,                 // do we control the video for everybody?
  adopt: null,                // { url, tabId }: a video that is already open in one of our tabs
  startAt: 0,                 // host: where the video that is being opened begins
  paused: false,              // host: did somebody stop the video on purpose?
  error: '', notice: '', ...over,
});
let A = fresh();
const players = new Map();    // port -> { top, area }; one per frame of the watch tab that has a video
let active = null;            // the port with the largest video
const panels = new Set();     // open side panels

const toBackground = (msg) => chrome.runtime.sendMessage({ to: 'background', ...msg }).catch((e) => ({ error: e.message }));

/* ---------- side panel ---------- */

let showTimer = 0;
function show() {             // several changes in a row become one update
  if (showTimer) return;
  showTimer = setTimeout(() => {
    showTimer = 0;
    chrome.runtime.sendMessage({ to: 'panel', view: view() }).catch(() => {});   // the panel is closed
    badge();
  }, 50);
}
const view = () => ({
  phase: A.phase, code: A.code, me: A.me, host: A.host, room: A.room, self: A.self, blocked: A.blocked,
  error: A.error, notice: A.notice, unread: A.unread, toasts: A.toasts, lost: A.lostAt !== null,
});
function notice(text) {
  A.notice = cleanText(text, 200);
  if (A.notice && !panels.size) active?.postMessage({ t: 'toast', who: '', text: A.notice });      // nobody would see it otherwise
  show();
}

let shownBadge = 0;
/** The number on the extension's icon: what the user misses while the panel is closed. */
function badge() {
  const count = panels.size ? 0 : A.unread + (A.host && A.room ? A.room.waiting.length + A.room.pending.length : 0);
  if (count === shownBadge) return;
  shownBadge = count;
  toBackground({ t: 'badge', count });
}
/** A short message in the watch tab. Everything shown there is also in the panel. */
function toast(who, text) { if (A.toasts) active?.postMessage({ t: 'toast', who, text }); }

/* ---------- entering and leaving ---------- */

function create({ name, signal, settings, toasts }) {
  A.link?.close();
  A = fresh({ phase: 'connecting', host: true, me: HOST, name, code: newCode(), toasts: toasts !== false, keep: signal?.keep ?? KEEP_PLACE });
  const mine = A;
  A.link = new Link({
    open() { mine.state = new RoomState(HOST, name, { settings }); mine.phase = 'in'; publish(); },
    join() {},                // a guest counts once they have said hello and the host has let them in
    message: hostMessage,
    leave(peer) {             // without a goodbye: they may come back
      const id = mine.ids.get(peer);
      if (!id) return;
      mine.ids.delete(peer);
      if (!mine.state.people.has(id)) { mine.state.leave(id); return publish(); }
      mine.state.lose(id);
      mine.gone.set(id, setTimeout(() => goodbye(id), mine.keep));
      publish();
    },
    fail,
  }, signal);
  A.link.host(A.code);
  show();
}

/** Host: somebody has left for good. */
function goodbye(id) {
  const name = A.state?.people.get(id)?.name;
  if (name === undefined) return;
  forget(id);
  A.state.leave(id);
  tellAll(A.state.line('event', `${name} left`, Date.now()));
  publish();
}
function forget(id) { clearTimeout(A.gone.get(id)); A.gone.delete(id); A.tickets.delete(id); A.ids.delete(peerOf(id)); }

function join({ name, code, signal, toasts }) {
  A.link?.close();
  A = fresh({ phase: 'connecting', name, code: showCode(code), toasts: toasts !== false, signal, keep: signal?.keep ?? KEEP_PLACE });
  if (cleanCode(code).length < 12) return fail('That room code is not complete.');
  call();
  show();
}

/** Guest: calls the host, for the first time or because the connection was lost. */
function call() {
  const link = A.link = new Link({
    open() {},
    join() { if (A.link === link) link.send(hostPeer(), { t: 'hello', v: PROTOCOL, name: A.name, ticket: A.ticket, last: A.chat.at(-1)?.id }); },
    message(_, msg) { if (A.link === link) guestMessage(msg); },
    leave() { if (A.link === link) lost('The connection to the host was lost.'); },
    fail(text) { if (A.link === link) lost(text); },
  }, A.signal);
  link.join(A.code);
}

/** Guest: whoever was in the room keeps trying for a while. The video goes on meanwhile. */
function lost(text) {
  if (A.phase !== 'in') return fail(text);
  const link = A.link;
  link.close();
  A.lostAt ??= Date.now();
  if (Date.now() - A.lostAt > A.keep) return fail('The connection to the host was lost, and the host did not answer any more.');
  setTimeout(() => { if (A.link === link) call(); }, CALL_AGAIN);
  show();
}
const hostPeer = () => [...A.link.conns.keys()][0];

function fail(text) {
  if (A.phase === 'idle') return;                    // already told
  A.link?.close();
  stopPlayers();
  A = fresh({ error: text });
  show();
}

function leaveRoom() {
  A.link?.broadcast({ t: 'end' });
  const link = A.link;
  stopPlayers();
  A = fresh();
  show();
  setTimeout(async () => { link?.close(); if (A.phase === 'idle') await toBackground({ t: 'endRoom' }); }, 300);
}

/* ---------- host: what guests ask for ---------- */

function hostMessage(peer, msg) {
  const st = A.state;
  if (!st) return;
  if (msg.t === 'hello') {
    if (msg.v !== PROTOCOL) return refuse(peer, 'The host uses another version of Goon2Gether. Both of you need the newest one.');
    const known = A.ids.get(peer);                   // a second hello is a guest who called again
    if (known) return st.people.has(known) ? welcome(known) : A.link.send(peer, { t: 'waiting' });
    const place = typeof msg.ticket === 'string' && [...A.tickets].find(([, ticket]) => ticket === msg.ticket)?.[0];
    if (place && st.comeBack(place)) return takeBack(place, peer, msg.last);
    const id = 'p' + crypto.randomUUID().slice(0, 8), answer = st.knock(id, msg.name);
    if (answer === 'full') return refuse(peer, 'Too many people are waiting to get in. Try again later.');
    A.ids.set(peer, id);
    if (answer === 'in') welcome(id, true);
    else {
      A.link.send(peer, { t: 'waiting' });
      toast('', `${st.waiting.at(-1).name} wants to join. Answer in the side panel.`);
    }
    return publish();
  }
  const id = A.ids.get(peer);
  if (!id || !st.people.has(id)) return;             // whoever has not been let in has no say
  switch (msg.t) {
    case 'end': return goodbye(id);
    case 'ping': return A.link.send(peer, { t: 'pong', c: msg.c, h: Date.now() });
    case 'add': {
      const r = act(id, 'add', { url: msg.url, now: msg.now, pos: msg.pos });
      if (r.status === 'pending') toast('', `${r.item.byName} wants to add a video from ${r.item.site}. Answer in the side panel.`);
      return A.link.send(peer, { t: 'added', error: r.error, status: r.status });
    }
    case 'status': st.setStatus(id, msg.phase, msg.drift); return publishSoon();
  }
  if (!FOR_ALL.has(msg.t)) return;                   // everything else is for the host alone
  const r = msg.t === 'say' ? say(id, msg.text) : msg.t === 'steer' ? steer(id, msg) : act(id, msg.t, msg);
  if (r?.error) A.link.send(peer, { t: 'notice', text: r.error });
}
const peerOf = (id) => [...A.ids].find(([, i]) => i === id)?.[0];

/** Only to people who have been let in. Everybody else is connected as well, but gets nothing of the room. */
function toGuests(msg) {
  A.link.broadcast(msg, [...A.ids].filter(([, id]) => A.state.people.has(id)).map(([peer]) => peer));
}
function welcome(id, isNew = false) {
  if (!A.tickets.has(id)) A.tickets.set(id, crypto.randomUUID());
  A.link.send(peerOf(id), { t: 'welcome', you: id, ticket: A.tickets.get(id), room: A.state.snapshot(Date.now()) });
  if (isNew) tellAll(A.state.line('event', `${A.state.people.get(id).name} joined`, Date.now()));
}
/** Somebody is back after losing the connection. They get what they have missed in the chat. */
function takeBack(id, peer, last) {
  const old = peerOf(id);                            // perhaps we have not noticed yet that the old connection is dead
  if (old) { A.ids.delete(old); A.link.kick(old); }
  clearTimeout(A.gone.get(id)); A.gone.delete(id);
  A.ids.set(peer, id);
  welcome(id);
  if (Number.isFinite(last)) for (const line of A.chat) if (line.id > last) A.link.send(peer, { t: 'line', line });
  publish();
}
function refuse(peer, text) {
  A.ids.delete(peer);
  A.link.send(peer, { t: 'refused', text });
  A.link.kick(peer);
}

/* ---------- control of the video ---------- */

/** Somebody has paused, jumped or changed the speed in their own player. The host's video does the same, and everybody follows it. */
function steer(by, m) {
  const st = A.state, r = st.steer(by, m, Date.now());
  if (!r.act) return r;
  if (by !== HOST) {
    if (!active || strayed()) return { error: 'The video of the host is not open right now.' };
    active.postMessage({ t: 'do', ...r.act });
  }
  const said = { ...r.act };
  if (said.playing && !A.paused) delete said.playing;          // it was only loading: nothing to tell
  if (r.act.playing !== undefined) A.paused = !r.act.playing;
  const text = describe(said);
  if (text) tellAll(st.line('event', text, Date.now(), st.people.get(by)));
  return r;
}
const strayed = () => [...players.values()].some((p) => p.left);
/** Tells people what they may do now, if that has changed. */
function tellRights(before) {
  for (const p of A.state.people.values()) for (const [right, words] of Object.entries(RIGHTS)) {
    const had = before.get(p.id)?.[right];
    if (p.id === HOST || had === p.rights[right]) continue;
    const own = right === 'control' ? ' You can still pause it for yourself.' : '';
    A.link.send(peerOf(p.id), { t: 'notice', text: p.rights[right] ? `You can ${words} now.` : `The host has decided that you cannot ${words}.${own}` });
  }
}

/** The room has voted for something. */
function carryOut(kind) {
  const st = A.state;
  if (kind === 'skip') { st.advance(); newVideo(); }
  else { active?.postMessage({ t: 'do', playing: kind === 'play' }); A.paused = kind === 'pause'; }
  tellAll(st.line('event', `The room voted to ${{ skip: 'skip the video', pause: 'pause', play: 'go on' }[kind]}`, Date.now()));
}
function newVideo() { A.sent = null; A.playback = null; A.paused = false; }

/* ---------- chat ---------- */

function say(by, text) {
  const r = A.state.say(by, text, Date.now());
  if (r.line) tellAll(r.line);
  return r;
}
function tellAll(line) { toGuests({ t: 'line', line }); addLine(line); }

/** A line of the chat has arrived. Guests check it, because they do not trust the host either. */
function addLine(l) {
  if (!l || !['chat', 'event'].includes(l.kind) || !Number.isFinite(l.id) || !Number.isFinite(l.at)) return;
  const line = {
    id: l.id, kind: l.kind, at: A.host ? l.at : A.clock.toLocal(l.at), by: l.by == null ? null : String(l.by),
    name: cleanText(l.name, LIMITS.name), text: cleanText(l.text, LIMITS.message),
  };
  A.chat = [...A.chat, line].slice(-KEPT);
  chrome.runtime.sendMessage({ to: 'panel', line }).catch(() => {});
  if (line.by === A.me) return;
  if (line.kind === 'chat') { A.unread++; show(); }
  toast(line.name, line.text);
}

/** One place for everything that changes the room. RoomState decides who may do what. */
function act(by, what, m) {
  const st = A.state, before = st.current;
  let r;
  switch (what) {
    case 'add': r = st.add(by, m.url, m); break;
    case 'remove': r = st.remove(by, m.id); break;
    case 'withdraw': r = !!st.deny(by, m.id); break;
    case 'approve': r = st.approve(by, m.id, m.wholeSite === true); break;
    case 'deny': {
      const item = st.deny(by, m.id);
      if (item && item.by !== by) A.link.send(peerOf(item.by), { t: 'notice', text: `The host did not approve your link from ${item.site}.` });
      r = !!item; break;
    }
    case 'move': r = st.move(by, m.id, m.step); break;
    case 'play': r = st.play(by, m.id); break;
    case 'next': r = st.next(by, m.id); break;
    case 'right': case 'rightAll': {
      const had = new Map([...st.people.values()].map((p) => [p.id, { ...p.rights }]));
      r = what === 'right' ? st.setRight(by, m.id, m.right, m.on) : st.setRightAll(by, m.right, m.on);
      tellRights(had);
      break;
    }
    case 'vote': {
      r = st.vote(by, m.kind, m.on, Date.now());
      if (r.line) { tellAll(r.line); setTimeout(() => { if (A.state === st) publish(); }, VOTE_LASTS + 100); }     // it may expire
      break;
    }
    case 'admit': r = st.admit(by, m.id); if (r) welcome(m.id, true); break;
    case 'reject': {
      const peer = peerOf(m.id);
      r = st.reject(by, m.id);
      if (r) refuse(peer, 'The host did not let you in.');
      break;
    }
    case 'kick': {
      const peer = peerOf(m.id), name = st.people.get(m.id)?.name;
      r = st.kick(by, m.id);
      if (r) { forget(m.id); if (peer) refuse(peer, 'The host removed you from the room.'); tellAll(st.line('event', `${name} was removed by the host`, Date.now())); }
      break;
    }
    case 'set': r = st.set(by, m.key, m.on); break;
    case 'ask': r = st.ask(by); break;
    case 'ready': r = st.setReady(by, m.on); break;
    case 'startNow': r = st.startNow(by); if (r) A.start = true; break;
  }
  if (st.current !== before) newVideo();
  publish();
  return r;
}

/** Sends the host's room to everybody, and applies it here as well. */
function publish() {
  clearTimeout(A.publishTimer); A.publishTimer = 0;
  if (!A.state) return;
  const now = Date.now();
  for (const kind of A.state.decided(now)) carryOut(kind);
  if (A.state.settle()) A.start = true;              // the last one is ready
  A.state.playback = A.playback;
  toGuests({ t: 'room', room: A.state.snapshot(now) });
  applyRoom(A.state.snapshot(now, true));
}
function publishSoon() { A.publishTimer ||= setTimeout(publish, 1000); }

/* ---------- guest: what the host says ---------- */

function guestMessage(msg) {
  switch (msg.t) {
    case 'waiting':
      if (A.lostAt !== null) { stopPlayers(); A = fresh({ link: A.link, name: A.name, code: A.code, signal: A.signal, keep: A.keep, toasts: A.toasts, phase: 'connecting' }); }   // too late: the place is gone
      if (A.phase === 'connecting') { A.phase = 'waiting'; show(); }
      return;
    case 'welcome': {
      const back = A.lostAt !== null;
      A.me = String(msg.you); A.ticket = String(msg.ticket); A.lostAt = null;
      if (A.phase !== 'in' || back) { A.phase = 'in'; pings = 0; ping(); }
      if (back) A.link.send(hostPeer(), { t: 'status', ...A.self });
      return applyRoom(msg.room);
    }
    case 'line': if (A.phase === 'in') addLine(msg.line); return;
    case 'room': if (A.phase === 'in') applyRoom(msg.room); return;
    case 'sync': {
      const p = cleanPlayback(msg.p);
      if (p && msg.id === A.opened) { A.playback = p; aim(); }
      return;
    }
    case 'pong': A.clock.add(Number(msg.c), Number(msg.h), Date.now()); return aim();
    case 'added':
      if (msg.error) return notice(msg.error);
      return notice({ pending: 'Sent to the host for approval.', playing: '' }[msg.status] ?? 'Added to the queue.');
    case 'notice': return notice(msg.text);
    case 'refused': return fail(cleanText(msg.text, 200));
    case 'end': return fail('The host has closed the room.');
  }
}

let pings = 0;
function ping() {
  if (A.host || A.phase !== 'in' || A.link.closed) return;
  clearTimeout(A.pingTimer);
  A.link.send(hostPeer(), { t: 'ping', c: Date.now() });
  A.pingTimer = setTimeout(ping, ++pings < 6 ? 400 : 3000);  // a few quick ones for a good first estimate
}

/* ---------- everybody: the room and its video ---------- */

function applyRoom(room) {
  if (!room || !Array.isArray(room.people) || !Array.isArray(room.queue) || !Array.isArray(room.pending)) return;
  if (!Array.isArray(room.check?.ready)) room.check = null;
  A.room = room;
  const item = room.current;
  if ((item?.id ?? null) !== A.opened) openVideo(item);
  if (!A.host && item) { const p = cleanPlayback(room.playback); if (p) { A.playback = p; aim(); } }
  const may = A.host || room.people.find((p) => p.id === A.me)?.rights?.control === true;
  if (may !== A.may) { A.may = may; active?.postMessage({ t: 'may', on: may }); }
  tellCheck();
  show();
}

/** The ready check in the words of the player: the host's video stands still, and everybody sees the question over the video. */
function checkView() {
  const c = A.room?.check;
  if (!c) return null;
  const missing = A.room.people.filter((p) => !p.lost && !c.ready.includes(p.id)).map((p) => cleanText(p.name, LIMITS.name));
  return { ready: c.ready.includes(A.me), missing: missing.slice(0, 3), more: Math.max(0, missing.length - 3) };
}
function tellCheck() {
  const check = checkView(), key = JSON.stringify(check), start = !!A.start;
  A.start = false;
  if (key === A.shownCheck && !start) return;
  A.shownCheck = key;
  active?.postMessage({ t: 'check', check, start });
}

async function openVideo(item) {
  const mine = A;
  stopPlayers(!!item);
  Object.assign(A, { opened: item?.id ?? null, startAt: 0, landed: null, blocked: null, playback: null });
  if (!item) return setSelf('idle');
  const link = parseVideoUrl(item.url);              // a guest does not trust the host's link either
  if (link.error) return setSelf('failed');
  setSelf('loading');
  const site = String(item.site);
  if (!(link.host === site || link.host.endsWith('.' + site))) return setSelf('failed');
  const tabId = A.adopt?.url === link.url ? A.adopt.tabId : undefined;
  if (A.host && tabId === undefined && item.start > 0) A.startAt = item.start;     // in our own tab it is there already
  const r = await toBackground({ t: 'openVideo', url: link.url, site, tabId });
  if (mine !== A || A.opened !== item.id) return;    // the room moved on in the meantime
  if (r?.access === false) { A.blocked = site; setSelf('blocked'); }
  else if (r?.error) setSelf('failed');
}
function reopen() { if (A.room?.current) openVideo(A.room.current); }

function setSelf(phase, drift = null) {
  const changed = A.self.phase !== phase || (drift === null) !== (A.self.drift === null) || Math.abs((A.self.drift ?? 0) - (drift ?? 0)) > 0.02;
  A.self = { phase, drift };
  if (!changed || A.phase !== 'in') return;
  if (A.host) { A.state.setStatus(HOST, phase, drift); publishSoon(); }
  else A.link.send(hostPeer(), { t: 'status', phase, drift });
  show();
}

/* ---------- the player in the watch tab ---------- */

/** pause: the next video may open in another tab, and this one must not go on underneath. */
function stopPlayers(pause = false) {
  for (const port of players.keys()) try { port.postMessage({ t: 'stop', pause }); } catch { /* the page is gone */ }
  players.clear();                                   // pages of the previous video stay silent from here on
  active = null;
}

function choose() {
  let best = null;
  for (const [port, p] of players) if (p.area > 0 && (!best || p.area > players.get(best).area)) best = port;
  if (best === active) return;
  active?.postMessage({ t: 'role', active: false });
  active = best;
  active?.postMessage({ t: 'role', active: true, host: A.host, may: A.may, start: A.startAt, check: checkView() });
  if (active) A.startAt = 0;
  aim();
}

/** Tells a guest's player where to be, in this computer's time. */
function aim() {
  if (A.host || !active || !A.playback) return;
  active.postMessage({ t: 'target', target: { ...A.playback, at: A.clock.toLocal(A.playback.at) } });
}

/** The host's player reports what it does; that is what everybody follows. */
function hostReport(m) {
  const p = cleanPlayback(m);
  if (!p || A.state?.current?.id !== A.opened) return;
  A.playback = p;
  const now = Date.now(), s = A.sent;
  const same = s && s.playing === p.playing && s.rate === p.rate && Math.abs(positionAt(s, p.at) - p.pos) < SYNC_DRIFT;
  if (same && now - A.sentAt < SYNC_EVERY) return;
  A.sent = p; A.sentAt = now;
  toGuests({ t: 'sync', id: A.opened, p });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'panel') {
    panels.add(port);
    port.onDisconnect.addListener(() => { panels.delete(port); badge(); });
    return badge();
  }
  if (port.name !== 'player') return;
  if (A.phase !== 'in' || !A.opened) return port.disconnect();
  players.set(port, { top: false, area: 0 });
  port.onDisconnect.addListener(() => { if (players.delete(port)) { if (port === active) { active = null; setSelf('loading'); } choose(); } });
  port.onMessage.addListener((m) => {
    const p = players.get(port);
    if (!p) return;                                  // belongs to the previous video
    if (m.t === 'page') {                            // only the top frame knows the address that counts
      const key = pageKey(m.href);
      A.landed ??= key;                              // where the link led to, after redirects
      p.left = key !== A.landed;
      if (p.left) setSelf('left');
      if (A.host && !p.left && m.title && A.state.current && A.state.current.title !== m.title) { A.state.setTitle(m.title); publishSoon(); }
    }
    if (m.t === 'video') { p.area = Number(m.area) || 0; choose(); }
    if (port !== active || strayed()) return;
    if (m.t === 'report' && A.host) hostReport(m);
    if (m.t === 'state') setSelf(m.phase, m.drift);
    if (m.t === 'ready') request({ t: 'ready', on: true });
    if (m.t === 'startNow') request({ t: 'startNow' });
    if (m.t === 'steer') request({ t: 'steer', id: A.opened, playing: m.playing, pos: m.pos, rate: m.rate });
    if (m.t === 'ended' && A.host && A.state.current?.id === A.opened) act(HOST, 'next', {});
  });
});

/* ---------- messages from the panel and the service worker ---------- */

const HOST_ONLY = new Set(['approve', 'deny', 'admit', 'reject', 'kick', 'set', 'right', 'rightAll']);
/* What everybody can ask for. RoomState says no to people without the right. */
const FOR_ALL = new Set(['remove', 'withdraw', 'play', 'next', 'move', 'ask', 'startNow', 'ready', 'say', 'steer', 'vote']);

/** Something this person wants from the room. The host decides at once, everybody else sends it there. */
function request(m) {
  if (!A.host) return A.link.send(hostPeer(), m);
  const r = m.t === 'say' ? say(HOST, m.text) : m.t === 'steer' ? steer(HOST, m) : act(HOST, m.t, m);
  if (r?.error) notice(r.error);
}

/** A keyboard shortcut. It does what the button in the panel would do. */
function command(name) {
  if (A.phase !== 'in' || A.lostAt !== null || !A.room) return;
  const { current, queue, check, votes } = A.room, mine = A.room.people.find((p) => p.id === A.me)?.rights;
  const may = (right) => A.host || mine?.[right] === true, no = (right) => notice(`The host has decided that you cannot ${RIGHTS[right]}.`);
  if (name === 'write') { if (may('chat')) active?.postMessage({ t: 'write', on: true }); else no('chat'); }
  if (name === 'next') {
    if (!current && !queue.length) notice('The queue is empty.');
    else if (may('videos')) request({ t: 'next', id: current?.id ?? null });
    else if (votes && current) request({ t: 'vote', kind: 'skip', on: !votes.skip.by.includes(A.me) });
    else no('videos');
  }
  if (name === 'ready') { if (check) request({ t: 'ready', on: true }); else if (may('control')) request({ t: 'ask' }); else no('control'); }
}
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.to !== 'room') return;
  if (m.t === 'view') { reply({ ...view(), chat: A.chat }); return; }
  if (m.t === 'seen') { if (A.unread) { A.unread = 0; show(); } return; }
  A.notice = '';
  if (m.t === 'create') create(m);
  else if (m.t === 'join') join(m);
  else if (m.t === 'leave') leaveRoom();
  else if (A.phase !== 'in') return;
  else if (m.t === 'reopen') reopen();
  else if (m.t === 'command') command(m.name);
  else if (m.t === 'written') active?.postMessage({ t: 'write', on: false });
  else if (m.t === 'accessChanged') { if (A.blocked) reopen(); else show(); }
  else if (m.t === 'tabClosed') { stopPlayers(); if (A.opened) setSelf('closed'); }
  else if (m.t === 'toasts') { A.toasts = m.on === true; show(); }
  else if (HOST_ONLY.has(m.t)) { if (A.host) request(m); }
  else if (m.t === 'add') {
    if (m.tabId != null) A.adopt = { url: m.url, tabId: m.tabId };             // stays here: tab numbers mean nothing to others
    request({ t: 'add', url: m.url, now: m.now === true, pos: m.pos });
  }
  else if (FOR_ALL.has(m.t)) { const { to, ...rest } = m; request(rest); }
});
