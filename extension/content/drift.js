/* Decides how a player gets back in step with the host. A plain script (content scripts cannot import modules);
   the unit tests load it the same way. Times in milliseconds, positions and drift in seconds. */
globalThis.G2GDrift ??= {
  START: 0.06,       // start correcting beyond this drift ...
  STOP: 0.02,        // ... and stop once it is this small, so the speed does not flicker
  JUMP: 0.8,         // a drift this large is not worth correcting with speed
  MAX_SPEED: 0.1,    // at most 10 % faster or slower
  JUMP_PAUSE: 3000,  // a jump needs time to load; no second one before that

  expected(target, now) {
    return target.playing ? target.pos + ((now - target.at) / 1000) * target.rate : target.pos;
  },

  /** The drift in a video that starts over by itself: just before the end and just after the start are close together. */
  around(drift, duration) {
    const half = duration / 2;
    return ((((drift + half) % duration) + duration) % duration) - half;
  },

  /** drift > 0 means ahead of the host. Returns { jump: true } or { rate, correcting }. */
  decide({ drift, base, correcting, sinceJump }) {
    const off = Math.abs(drift);
    if (off > this.JUMP && sinceJump > this.JUMP_PAUSE) return { jump: true };
    if (off < (correcting ? this.STOP : this.START)) return { rate: base, correcting: false };
    const wanted = Math.min(this.MAX_SPEED, Math.max(0.02, off * 0.5));
    const step = Math.round(wanted * 50) / 50;                          // steps of 2 %
    return { rate: base * (1 - Math.sign(drift) * step), correcting: true };
  },
};
