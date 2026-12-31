/* The peer-to-peer connection. The host is the centre of a star: guests only talk to the host.
   Messages travel as JSON text, so nothing but plain data can arrive.
   PeerJS' public server only introduces the two sides to each other; it never sees what the room says. */

const PREFIX = 'goon2gether-';
const ALIVE = 2000, SILENT = 15000, MAX_MESSAGE = 400_000;
const TRIES = 3, PATIENCE = 10000;                    // how often and how long a guest waits for the host's first answer
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';   // without 0/o, 1/l/i

/** 12 characters, about 59 bits: nobody finds a room by guessing. */
export function newCode() {
  const out = [];
  while (out.length < 12) {
    const [n] = crypto.getRandomValues(new Uint8Array(1));
    if (n < 248) out.push(ALPHABET[n % 31]);          // 248 = 8 x 31, so every character is equally likely
  }
  return showCode(out.join(''));
}
export const cleanCode = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** In groups of four, easy to read out. Spaces, not dashes: nobody should wonder whether to type them. */
export const showCode = (v) => cleanCode(v).replace(/(.{4})(?=.)/g, '$1 ');

/* One certificate for all connections, ready before the first one. Otherwise every connection makes its own, and when two
   guests arrive at the same moment Chrome now and then answers one of them too early ("no identity available"). */
const certificate = RTCPeerConnection.generateCertificate({ name: 'ECDSA', namedCurve: 'P-256' });

const REASONS = {
  'peer-unavailable': 'No room with that code is open.',
  'unavailable-id': 'That room code is already in use. Create the room again.',
  network: 'The connection server cannot be reached.',
  'server-error': 'The connection server cannot be reached.',
  'socket-error': 'The connection server cannot be reached.',
  'browser-incompatible': 'This browser does not support peer-to-peer connections.',
};

/* Only a service that tells each browser its own address (STUN). PeerJS also names relays for people who cannot connect directly,
   but those were closed in December 2023. */
const NETWORK = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };

export class Link {
  /** on: { open(), join(id), message(id, msg), leave(id), fail(text) }
      signal: another PeerJS server, and for tests a delay added to every message (keep is for room.js) */
  constructor(on, signal = {}) {
    const { delay = 0, jitter = 0, keep, ...server } = signal ?? {};
    Object.assign(this, { on, server, delay, jitter, conns: new Map(), closed: false, up: false });
    this.timer = setInterval(() => this.#beat(), ALIVE);
  }

  async host(code) {
    if (!(await this.#start(PREFIX + cleanCode(code)))) return;
    this.peer.on('open', () => { if (!this.up) { this.up = true; this.on.open(); } });
    this.peer.on('connection', (c) => this.#add(c));
  }

  async join(code) {
    if (!(await this.#start())) return;
    this.tries = 0;
    this.peer.on('open', () => { if (!this.tries) this.#dial(PREFIX + cleanCode(code)); });
  }

  /** The room asks the server for its own id; a guest takes any. */
  async #start(id) {
    const config = { ...(this.server.config ?? NETWORK), certificates: [await certificate] };
    if (this.closed) return false;                   // left again while waiting
    const options = { ...this.server, config };
    this.peer = id ? new Peer(id, options) : new Peer(options);
    this.#watch();
    return true;
  }

  /** Guest: calls the host, and calls again if the line breaks before the host has answered. */
  #dial(id) {
    if (this.closed || this.up) return;
    clearTimeout(this.redial);
    if (this.tries++ >= TRIES) return this.#fail('The host did not answer. A firewall or strict router can block direct connections.');
    const c = this.peer.connect(id, { reliable: true });
    if (!c) return this.#fail(REASONS.network);
    this.again = () => { this.again = null; clearTimeout(this.redial); this.conns.delete(c.peer); c.close(); this.redial = setTimeout(() => this.#dial(id), 300); };
    this.redial = setTimeout(() => this.again?.(), PATIENCE);
    this.#add(c);
  }

  #watch() {
    // losing the server does not touch open connections; it only stops new guests from finding the room
    this.peer.on('disconnected', () => setTimeout(() => { if (!this.closed && !this.peer.destroyed) this.peer.reconnect(); }, 3000));
    this.peer.on('error', (e) => {
      if (this.up) return;                           // open connections do not depend on the server
      if (e.type === 'webrtc') return void this.again?.();
      this.#fail(REASONS[e.type] ?? `Connection failed (${e.type}).`);
    });
  }

  #fail(text) { if (!this.closed) { this.close(); this.on.fail(text); } }

  #add(c) {
    c.on('open', () => {
      this.conns.set(c.peer, { c, heard: Date.now() });
      this.on.join(c.peer);
    });
    c.on('data', (data) => {
      const known = this.conns.get(c.peer);
      if (!known || known.c !== c || typeof data !== 'string' || data.length > MAX_MESSAGE) return;
      known.heard = Date.now();
      let msg;
      try { msg = JSON.parse(data); } catch { return; }
      if (!msg || typeof msg.t !== 'string' || msg.t === 'alive') return;
      if (this.again) { this.again = null; clearTimeout(this.redial); this.up = true; }   // the host has answered
      this.on.message(c.peer, msg);
    });
    const gone = () => { if (this.again) this.again(); else this.#drop(c); };
    c.on('close', gone);
    c.on('error', gone);
  }

  #drop(c) {
    if (this.conns.get(c.peer)?.c !== c) return;
    this.conns.delete(c.peer);
    c.close();
    if (!this.closed) this.on.leave(c.peer);
  }

  /** A crashed browser says no goodbye: whoever stays silent for too long is gone. */
  #beat() {
    for (const { c, heard } of [...this.conns.values()]) {
      if (Date.now() - heard > SILENT) this.#drop(c);
      else this.#send(c, '{"t":"alive"}');
    }
  }

  #send(c, text) {
    if (!this.delay && !this.jitter) { if (c.open) c.send(text); return; }
    // tests only: a slow, uneven line. The order stays, as on the real connection
    const now = Date.now();
    c.g2gFree = Math.max(c.g2gFree ?? 0, now + this.delay + Math.random() * this.jitter);
    setTimeout(() => { if (c.open) c.send(text); }, c.g2gFree - now);
  }

  send(id, msg) { const k = this.conns.get(id); if (k) this.#send(k.c, JSON.stringify(msg)); }
  /** To everybody who is connected, or only to these. */
  broadcast(msg, ids = this.conns.keys()) {
    const text = JSON.stringify(msg);
    for (const id of ids) { const k = this.conns.get(id); if (k) this.#send(k.c, text); }
  }
  kick(id) { const k = this.conns.get(id); if (k) setTimeout(() => this.#drop(k.c), 300); }   // lets the last message out

  close() {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.redial);
    this.again = null;
    this.conns.clear();
    this.peer?.destroy();
  }
}
