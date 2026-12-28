/* How far the host's clock is from ours. The sample with the shortest round trip is the most exact one. */
export class HostClock {
  constructor(keep = 10) { this.keep = keep; this.samples = []; this.offset = 0; }

  /** sent and got on our clock, host = the host's clock when it answered */
  add(sent, host, got) {
    const rtt = got - sent;
    if (!(rtt >= 0) || !Number.isFinite(host)) return;
    this.samples.push({ rtt, offset: host + rtt / 2 - got });
    if (this.samples.length > this.keep) this.samples.shift();
    this.offset = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
  }

  /** a moment on the host's clock, on ours */
  toLocal(hostTime) { return hostTime - this.offset; }
}

/** Accepts a playback message only if every field makes sense. */
export function cleanPlayback(p) {
  if (!p || typeof p.playing !== 'boolean' || ![p.pos, p.at, p.rate].every(Number.isFinite)) return null;
  if (p.pos < 0 || p.rate < 0.1 || p.rate > 8) return null;
  return { playing: p.playing, pos: p.pos, at: p.at, rate: p.rate };
}

/** 754.2 -> "12:34" */
export function timecode(seconds) {
  const s = Math.floor(seconds), two = (n) => String(n).padStart(2, '0');
  return (s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)) + ':' + two(s % 60);
}

/** What somebody did to the video, for the chat: "jumped to 12:34 and paused". */
export function describe({ playing, pos, rate }) {
  const did = [];
  if (pos !== undefined) did.push(`jumped to ${timecode(pos)}`);
  if (rate !== undefined) did.push(`set the speed to ${Math.round(rate * 100) / 100}x`);
  if (playing !== undefined) did.push(playing ? 'pressed play' : 'paused');
  return did.join(' and ');
}

/** Where the video should be at a moment on the same clock as p.at. */
export const positionAt = (p, now) => (p.playing ? p.pos + ((now - p.at) / 1000) * p.rate : p.pos);
