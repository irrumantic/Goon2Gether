import test from 'node:test';
import assert from 'node:assert/strict';
import { HostClock, cleanPlayback, describe, positionAt, timecode } from '../../extension/shared/clock.js';
import '../../extension/content/drift.js';
const D = globalThis.G2GDrift;

test('the clock trusts the fastest answer', () => {
  const c = new HostClock();                       // the host is 5000 ms ahead
  c.add(0, 5000 + 280, 300);                       // slow and lopsided
  c.add(1000, 6000 + 10, 1020);                    // fast
  c.add(2000, 7000 + 20, 2250);
  assert.equal(c.offset, 5000);
  assert.equal(c.toLocal(9000), 4000);
});
test('nonsense from the network is refused', () => {
  for (const bad of [null, {}, { playing: 1, pos: 0, at: 0, rate: 1 }, { playing: true, pos: NaN, at: 0, rate: 1 }, { playing: true, pos: -1, at: 0, rate: 1 },
    { playing: true, pos: 0, at: 0, rate: 0 }, { playing: true, pos: 0, at: 0, rate: 99 }, { playing: true, pos: '1', at: 0, rate: 1 }])
    assert.equal(cleanPlayback(bad), null);
});
test('the position follows time and speed, and stands still while paused', () => {
  assert.equal(positionAt({ playing: true, pos: 10, at: 1000, rate: 1.5 }, 3000), 13);
  assert.equal(positionAt({ playing: false, pos: 10, at: 1000, rate: 1 }, 9000), 10);
});
test('small drift is left alone, medium drift changes the speed, large drift jumps', () => {
  const d = (drift, o = {}) => D.decide({ drift, base: 1, correcting: false, sinceJump: 1e9, ...o });
  assert.deepEqual(d(0.05), { rate: 1, correcting: false });
  assert.ok(d(0.3).rate < 1 && d(-0.3).rate > 1);
  assert.ok(d(-0.7).rate <= 1 + D.MAX_SPEED + 1e-9);
  assert.ok(d(5).jump && !d(5, { sinceJump: 500 }).jump);
  assert.ok(d(0.04, { correcting: true }).correcting);
});
test('a simulated player settles without swinging around the host', () => {
  for (const start of [0.7, -0.7, 0.2, -0.2]) for (const base of [1, 1.5]) {
    let drift = start, correcting = false, over = 0;
    for (let i = 0; i < 150; i++) {                // 30 s in steps of 200 ms
      const r = D.decide({ drift, base, correcting, sinceJump: 1e9 });
      correcting = r.correcting; drift += (r.rate - base) * 0.2;
      if (Math.sign(drift) !== Math.sign(start)) over = Math.max(over, Math.abs(drift));
    }
    assert.ok(Math.abs(drift) < D.START, `from ${start} to ${drift}`);
    assert.ok(over < D.START, `overshoot ${over}`);
  }
});
test('in a video that starts over, the end and the start are close together', () => {
  assert.ok(Math.abs(D.around(9.9, 10) - -0.1) < 1e-9);                // 9.95 here, 0.05 at the host: a little behind
  assert.ok(Math.abs(D.around(-9.9, 10) - 0.1) < 1e-9);
  assert.ok(Math.abs(D.around(0.3, 10) - 0.3) < 1e-9);
});
test('the chat says what somebody did to the video', () => {
  assert.deepEqual([5, 754.9, 3725].map(timecode), ['0:05', '12:34', '1:02:05']);
  assert.equal(describe({ pos: 754.2, playing: false }), 'jumped to 12:34 and paused');
  assert.equal(describe({ playing: true }), 'pressed play');
  assert.equal(describe({ rate: 1.25 }), 'set the speed to 1.25x');
  assert.equal(describe({}), '');
});
