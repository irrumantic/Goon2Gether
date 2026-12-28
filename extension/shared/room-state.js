/* The room as the host sees it: people and what they may do, queue, who and what is waiting for approval, votes, the ready check
   and what is playing.
   Only the host's copy counts; everybody else receives snapshots of it. No browser APIs, so it can be unit tested. */
import { RIGHTS, cleanSettings } from './settings.js';
import { DEFAULT_SITES } from './sites.js';
import { isListed, parseVideoUrl, siteOf } from './urls.js';

export const LIMITS = { queue: 100, pendingEach: 5, name: 24, title: 120, waiting: 20, message: 500, burst: 6, steps: 24, burstTime: 6000 };

export const cleanText = (v, max) =>
  String(v ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** What people can vote for, and the right that makes a vote unnecessary. lasts: in ms */
const VOTES = {
  skip: { does: 'skip this video', instead: 'videos', lasts: Infinity },
  pause: { does: 'pause', instead: 'control', lasts: 30000 },
  play: { does: 'go on', instead: 'control', lasts: 30000 },
};
export const VOTE_LASTS = VOTES.pause.lasts;
const denied = (right) => ({ error: `The host has decided that you cannot ${RIGHTS[right]}.` });

/** No brackets: "(host)" and "(you)" behind a name are ours. */
const cleanName = (v) => cleanText(String(v ?? '').replace(/[()\uff08\uff09]/g, ' '), LIMITS.name);
/** What a name looks like. Two names that look the same count as the same. */
const looks = (name) => name.normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '').trim().toLowerCase();

export class RoomState {
  constructor(hostId, hostName, { sites = DEFAULT_SITES, settings } = {}) {
    this.hostId = hostId;
    this.sites = [...sites];      // allowed from the start
    this.approvedSites = [];      // approved by the host, for this room only
    this.people = new Map();
    this.queue = [];
    this.pending = [];
    this.current = null;
    this.playback = null;         // { playing, pos, at, rate }, "at" on the host's clock
    this.settings = cleanSettings(settings);
    this.waiting = [];            // people with the code whom the host has not let in yet
    this.check = null;            // ready check: { ready: [ids] }; the video stands still meanwhile
    this.said = new Map();        // id -> when they wrote their last messages
    this.steered = new Map();     // id -> when they last paused, jumped and so on
    this.voted = new Map();       // id -> when they last voted
    this.votes = { skip: new Map(), pause: new Map(), play: new Map() };       // id -> when
    this.serial = 0;
    this.lines = 0;
    this.join(hostId, hostName);
  }

  isHost(id) { return id === this.hostId; }

  /* ----- people ----- */

  /** Nobody can pass for somebody else who is already here: the second Kim becomes "Kim 2". */
  #freeName(name) {
    let wanted = cleanName(name);
    if (!looks(wanted)) wanted = 'Guest';
    const taken = new Set([...this.people.values(), ...this.waiting].map((p) => looks(p.name)));
    let out = wanted;
    for (let n = 2; taken.has(looks(out)); n++) out = `${wanted.slice(0, LIMITS.name - 4).trim()} ${n}`;
    return out;
  }

  join(id, name) {
    this.people.set(id, { id, name: this.#freeName(name), phase: 'idle', drift: null, lost: false, rights: { ...this.settings.rights } });
  }

  /** People whose connection is there. The others keep their place for a while, but nobody waits for them. */
  present() { return [...this.people.values()].filter((p) => !p.lost); }
  isHere(id) { return this.people.has(id) && !this.people.get(id).lost; }

  /** The connection to somebody broke. They may come back. */
  lose(id) { const p = this.people.get(id); if (p) Object.assign(p, { lost: true, phase: 'idle', drift: null }); }
  comeBack(id) { const p = this.people.get(id); if (p) p.lost = false; return !!p; }

  /** Somebody with the code wants to come in. Says 'in', 'waiting' or 'full'. */
  knock(id, name) {
    if (!this.settings.ask) { this.join(id, name); return 'in'; }
    if (this.waiting.length >= LIMITS.waiting) return 'full';
    this.waiting.push({ id, name: this.#freeName(name) });
    return 'waiting';
  }

  #unwait(by, id) {
    const person = this.waiting.find((p) => p.id === id);
    if (!this.isHost(by) || !person) return null;
    this.waiting = this.waiting.filter((p) => p !== person);
    return person;
  }
  admit(by, id) {
    const person = this.#unwait(by, id);
    if (person) this.join(id, person.name);
    return !!person;
  }
  reject(by, id) { return !!this.#unwait(by, id); }

  /** Removes somebody who is already in. */
  kick(by, id) {
    if (!this.isHost(by) || this.isHost(id) || !this.people.has(id)) return false;
    this.leave(id);
    return true;
  }

  leave(id) {
    this.people.delete(id);
    this.said.delete(id);
    this.steered.delete(id);
    this.voted.delete(id);
    this.waiting = this.waiting.filter((p) => p.id !== id);
    this.pending = this.pending.filter((i) => i.by !== id);
  }

  setStatus(id, phase, drift) {
    const p = this.people.get(id);
    if (p) Object.assign(p, { phase: cleanText(phase, 16), drift: Number.isFinite(drift) ? drift : null });
  }

  /* ----- what people may do: everything, until the host decides otherwise ----- */

  /** right: one of RIGHTS */
  can(id, right) { return this.isHost(id) || this.people.get(id)?.rights[right] === true; }

  setRight(by, id, right, on) {
    const person = this.people.get(id);
    if (!this.isHost(by) || this.isHost(id) || !person || !Object.hasOwn(RIGHTS, right)) return false;
    person.rights[right] = on === true;
    return true;
  }

  /** For everybody at once, and for whoever arrives later. */
  setRightAll(by, right, on) {
    if (!this.isHost(by) || !Object.hasOwn(RIGHTS, right)) return false;
    this.settings.rights[right] = on === true;
    for (const p of this.people.values()) if (!this.isHost(p.id)) p.rights[right] = on === true;
    return true;
  }

  /** ask: only counts for people who arrive from now on. Whoever is waiting still needs an answer. */
  set(by, key, on) {
    if (!this.isHost(by) || !['ask', 'votes'].includes(key)) return false;
    this.settings[key] = on === true;
    return true;
  }

  /* ----- votes: for people who may not do it themselves ----- */

  /** Somebody votes, or takes their vote back. Returns { line } for the chat, { error }, or nothing. */
  vote(by, kind, on, now) {
    if (!Object.hasOwn(VOTES, kind) || !this.people.has(by) || !this.current || this.check) return {};
    if (!this.settings.votes) return { error: 'There are no votes in this room.' };
    if (this.can(by, VOTES[kind].instead)) return { error: 'You can do that without a vote.' };
    if (on !== true) { this.votes[kind].delete(by); return {}; }
    if (this.votes[kind].has(by)) return {};
    if (this.#tooOften(this.voted, by, now, LIMITS.burst)) return { error: 'Too many votes at once. Wait a few seconds.' };
    this.votes[kind].set(by, now);
    const { count, needed } = this.tally(now)[kind];
    return { line: this.line('event', `voted to ${VOTES[kind].does}: ${count} of ${needed}`, now, this.people.get(by)) };
  }

  /** How the votes stand. More than half of the people who are here have to agree, the host included, although the host has no
      need to vote. Votes to pause or go on are about this moment and soon expire. */
  tally(now) {
    const needed = Math.floor(this.present().length / 2) + 1, out = {};
    for (const [kind, { instead, lasts }] of Object.entries(VOTES)) {
      for (const [id, at] of this.votes[kind]) if (!this.isHere(id) || this.can(id, instead) || now - at >= lasts) this.votes[kind].delete(id);
      out[kind] = { by: [...this.votes[kind].keys()], count: this.votes[kind].size, needed };
    }
    return out;
  }

  /** Call after every change: what the room has just decided. */
  decided(now) {
    if (!this.settings.votes) { this.#forgetVotes(); return []; }
    const kinds = Object.entries(this.tally(now)).filter(([, v]) => v.count >= v.needed).map(([kind]) => kind);
    for (const kind of kinds) this.votes[kind].clear();
    return kinds;
  }
  #forgetVotes(...kinds) { for (const kind of kinds.length ? kinds : Object.keys(VOTES)) this.votes[kind].clear(); }

  /* ----- the video ----- */

  /** Somebody paused, jumped or changed the speed. Returns what the video has to do: { act }, or { error }, or nothing. */
  steer(by, { id, playing, pos, rate }, now) {
    if (!this.can(by, 'control')) return denied('control');
    if (!this.current || id !== this.current.id || this.check) return {};   // meant for the previous video, or everybody is waiting
    const act = {};
    if (typeof playing === 'boolean') act.playing = playing;
    if (Number.isFinite(pos) && pos >= 0) act.pos = pos;
    if (Number.isFinite(rate) && rate >= 0.1 && rate <= 8) act.rate = rate;
    if (!Object.keys(act).length) return {};
    if (this.#tooOften(this.steered, by, now, LIMITS.steps)) return { error: 'Too many changes at once. Wait a few seconds.' };
    if (act.playing !== undefined) this.#forgetVotes('pause', 'play');
    return { act };
  }

  #tooOften(when, by, now, most) {
    const recent = (when.get(by) ?? []).filter((t) => now - t < LIMITS.burstTime);
    if (recent.length < most) recent.push(now);
    else return true;
    when.set(by, recent);
    return false;
  }

  /* ----- chat ----- */

  /** A message for everybody in the room, or the reason why not. */
  say(by, text, now) {
    const person = this.people.get(by);
    if (!person) return { error: 'You are not in this room.' };
    if (!this.can(by, 'chat')) return denied('chat');
    const clean = cleanText(text, LIMITS.message);
    if (!clean) return { error: 'The message is empty.' };
    if (this.#tooOften(this.said, by, now, LIMITS.burst)) return { error: 'Too many messages at once. Wait a few seconds.' };
    return { line: this.line('chat', clean, now, person) };
  }

  line(kind, text, now, person = null) {
    return { id: ++this.lines, kind, at: now, by: person?.id ?? null, name: person?.name ?? '', text };
  }

  /* ----- ready check ----- */

  /** Asks whether everybody is ready. If nothing is on, the first video of the queue is opened for it. */
  ask(by) {
    if (!this.can(by, 'control')) return denied('control');
    if (this.present().length < 2) return { error: 'Nobody else is here yet.' };
    if (!this.current && !this.queue.length) return { error: 'Add a video first.' };
    if (!this.current) this.advance();
    this.check = { ready: [by] };                    // whoever asks is ready
    return {};
  }

  setReady(by, on) {
    if (!this.check || !this.people.has(by)) return false;
    const others = this.check.ready.filter((id) => id !== by);
    this.check.ready = on === true ? [...others, by] : others;
    return true;
  }

  /** Does not wait for the rest. */
  startNow(by) {
    if (!this.can(by, 'control') || !this.check) return false;
    this.check = null;
    return true;
  }

  /** Call after every change. True when the last one has become ready, or has left, and the video can start. */
  settle() {
    if (!this.check) return false;
    if (this.present().length < 2) { this.check = null; return false; }     // everybody left: no reason to start
    if (!this.present().every((p) => this.check.ready.includes(p.id))) return false;
    this.check = null;
    return true;
  }

  /* ----- queue ----- */

  /** Links from sites that are not allowed wait for the host, unless the host added them.
      now: play it at once, from this position, if they may choose the videos. */
  add(by, text, { now = false, pos = 0 } = {}) {
    const person = this.people.get(by);
    if (!person) return { error: 'You are not in this room.' };
    if (!this.can(by, 'add')) return denied('add');
    const link = parseVideoUrl(text);
    if (link.error) return link;
    if (this.queue.length >= LIMITS.queue) return { error: 'The queue is full.' };
    const allowed = [...this.sites, ...this.approvedSites];
    const item = {
      id: 'v' + ++this.serial, url: link.url, host: link.host, site: siteOf(link.host, allowed),
      title: '', by, byName: person.name,
    };
    // a site the host approved also counts over http, because the host saw the link
    const ok = this.isHost(by) || isListed(link.url, this.sites) || this.approvedSites.includes(item.site);
    if (ok) {
      this.queue.push(item);
      if (now !== true || !this.can(by, 'videos')) return { status: 'queued', item };
      item.start = Number.isFinite(pos) && pos > 0 ? pos : 0;
      this.play(by, item.id);
      return { status: 'playing', item };
    }
    if (this.pending.filter((i) => i.by === by).length >= LIMITS.pendingEach)
      return { error: 'Wait until the host has answered your other links.' };
    this.pending.push(item);
    return { status: 'pending', item };
  }

  approve(by, id, wholeSite = false) {
    const item = this.pending.find((i) => i.id === id);
    if (!this.isHost(by) || !item) return false;
    if (wholeSite && !this.approvedSites.includes(item.site)) this.approvedSites.push(item.site);
    const passes = (i) => i === item || (wholeSite && i.site === item.site);
    this.queue.push(...this.pending.filter(passes));
    this.pending = this.pending.filter((i) => !passes(i));
    return true;
  }

  deny(by, id) {
    const item = this.pending.find((i) => i.id === id);
    if (!item || !(this.isHost(by) || item.by === by)) return null;
    this.pending = this.pending.filter((i) => i !== item);
    return item;
  }

  /** The host removes anything, everybody else only what they added. */
  remove(by, id) {
    const item = this.queue.find((i) => i.id === id);
    if (!item || !(this.isHost(by) || item.by === by)) return false;
    this.queue = this.queue.filter((i) => i !== item);
    return true;
  }

  move(by, id, step) {
    const from = this.queue.findIndex((i) => i.id === id), to = from + Math.sign(step);
    if (!this.can(by, 'videos') || from < 0 || to < 0 || to >= this.queue.length) return false;
    this.queue.splice(to, 0, ...this.queue.splice(from, 1));
    return true;
  }

  play(by, id) {
    const item = this.queue.find((i) => i.id === id);
    if (!this.can(by, 'videos') || !item) return false;
    this.queue = this.queue.filter((i) => i !== item);
    this.#show(item);
    return true;
  }

  /** The next video, or nothing when the queue is empty. from: the video to leave, so that two people who press Next at the
      same moment do not skip two. */
  next(by, from = this.current?.id ?? null) {
    if (!this.can(by, 'videos') || from !== (this.current?.id ?? null)) return false;
    this.advance();
    return true;
  }
  /** The same, because the video has ended or the room has voted for it. */
  advance() { this.#show(this.queue.shift() ?? null); }

  #show(item) {
    this.current = item;
    this.playback = null;
    this.check = null;
    this.#forgetVotes();
  }

  setTitle(title) { if (this.current) this.current.title = cleanText(title, LIMITS.title); }

  /** What guests see. The host also sees who is waiting. votes: null if there are none in this room. */
  snapshot(now, forHost = false) {
    return structuredClone({
      hostId: this.hostId, people: [...this.people.values()], queue: this.queue, pending: this.pending,
      current: this.current, playback: this.playback, approvedSites: this.approvedSites, check: this.check,
      votes: this.settings.votes ? this.tally(now) : null, ...(forHost && { waiting: this.waiting, settings: this.settings }),
    });
  }
}
