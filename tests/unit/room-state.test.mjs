import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, RoomState } from '../../extension/shared/room-state.js';

const YT = 'https://www.youtube.com/watch?v=';
const room = () => { const r = new RoomState('h', 'Host'); r.join('g', 'Guest A'); r.join('k', 'Guest B'); return r; };

test('a guest adds from an allowed site without asking', () => {
  const r = room();
  assert.equal(r.add('g', YT + 1).status, 'queued');
  assert.equal(r.queue.length, 1);
});
test('a link from any other site waits for the host', () => {
  const r = room();
  assert.equal(r.add('g', 'https://videos.example.com/1').status, 'pending');
  assert.deepEqual([r.queue.length, r.pending.length], [0, 1]);
});
test('the host does not need to approve their own links', () => {
  assert.equal(room().add('h', 'https://videos.example.com/1').status, 'queued');
});
test('only the host approves and denies', () => {
  const r = room(), { item } = r.add('g', 'https://videos.example.com/1');
  assert.equal(r.approve('g', item.id), false);
  assert.equal(r.approve('k', item.id, true), false);
  assert.equal(r.deny('k', item.id), null);
  assert.equal(r.pending.length, 1);
});
test('everybody orders, plays and skips, unless the host has taken that away', () => {
  const r = room(), a = r.add('g', YT + 1).item, b = r.add('g', YT + 2).item;
  assert.ok(r.move('g', b.id, -1));
  assert.deepEqual(r.queue.map((i) => i.id), [b.id, a.id]);
  assert.ok(r.play('k', a.id) && r.current.id === a.id && r.queue.length === 1);
  r.setControl('h', 'g', false);
  assert.ok(!r.move('g', b.id, 1) && !r.play('g', b.id) && !r.next('g') && r.ask('g').error);
  assert.ok(r.next('k') && r.current.id === b.id);
});
test('approving one link does not approve its site', () => {
  const r = room(), { item } = r.add('g', 'https://example.com/1');
  r.approve('h', item.id);
  assert.equal(r.add('g', 'https://example.com/2').status, 'pending');
});
test('approving the site lets its other links through, also later ones, but no lookalikes', () => {
  const r = room(), { item } = r.add('g', 'https://example.com/1');
  r.add('k', 'https://www.example.com/2'); r.add('k', 'https://other.net/3');
  r.approve('h', item.id, true);
  assert.deepEqual([r.queue.length, r.pending.length], [2, 1]);
  assert.equal(r.add('g', 'https://example.com/4').status, 'queued');
  assert.equal(r.add('g', 'https://notexample.com/5').status, 'pending');
});
test('a denied link is gone, and its sender can withdraw it', () => {
  const r = room(), a = r.add('g', 'https://example.com/1').item, b = r.add('g', 'https://example.com/2').item;
  assert.equal(r.deny('h', a.id).by, 'g');
  assert.equal(r.deny('g', b.id).id, b.id);
  assert.deepEqual([r.queue.length, r.pending.length], [0, 0]);
});
test('guests remove only what they added', () => {
  const r = room(), { item } = r.add('g', YT + 1);
  assert.equal(r.remove('k', item.id), false);
  assert.equal(r.remove('g', item.id), true);
});
test('the queue advances and ends empty', () => {
  const r = room(); r.add('g', YT + 1); r.add('g', YT + 2);
  r.next('h'); assert.match(r.current.url, /v=1$/);
  r.next('h'); assert.match(r.current.url, /v=2$/);
  r.next('h'); assert.equal(r.current, null);
});
test('nobody can flood the host with links or fill the queue without end', () => {
  const r = room();
  for (let i = 0; i < LIMITS.pendingEach; i++) r.add('g', 'https://example.com/' + i);
  assert.ok(r.add('g', 'https://example.com/x').error);
  assert.equal(r.add('k', 'https://example.com/y').status, 'pending');
  for (let i = 0; i < LIMITS.queue; i++) r.add('g', YT + i);
  assert.ok(r.add('g', YT + 'x').error);
});
test('strangers cannot add, and a leaving guest takes their open requests along', () => {
  const r = room();
  assert.ok(r.add('nobody', YT + 1).error);
  r.add('g', 'https://example.com/1'); r.leave('g');
  assert.equal(r.pending.length, 0);
});
test('names lose control characters and are cut', () => {
  const r = room(); r.join('x', 'a\u202eb\n' + 'c'.repeat(99));
  assert.equal(r.people.get('x').name.length, LIMITS.name);
  assert.ok(!/[\u202e\n]/.test(r.people.get('x').name));
});

/* ----- who gets in ----- */

test('somebody with the code waits until the host lets them in', () => {
  const r = room();
  assert.equal(r.knock('x', 'Kim'), 'waiting');
  assert.ok(!r.people.has('x') && r.add('x', YT + 1).error && r.say('x', 'hi', 0).error);
  assert.ok(!r.admit('g', 'x') && !r.reject('g', 'x') && !r.admit('x', 'x'));
  assert.ok(r.admit('h', 'x') && r.people.get('x').name === 'Kim' && !r.waiting.length);
});
test('guests are not told who is waiting', () => {
  const r = room(); r.knock('x', 'Kim');
  assert.ok(!JSON.stringify(r.snapshot()).includes('Kim'));
  assert.equal(r.snapshot(true).waiting[0].name, 'Kim');
});
test('a declined person is gone, and one who gives up as well', () => {
  const r = room(); r.knock('x', 'Kim'); r.knock('y', 'Lou');
  assert.ok(r.reject('h', 'x')); r.leave('y');
  assert.deepEqual([r.waiting.length, r.people.size], [0, 3]);
});
test('the host can stop asking, which does not let in whoever is waiting already', () => {
  const r = room(); r.knock('x', 'Kim');
  assert.equal(r.setAskJoin('g', false), false);
  r.setAskJoin('h', false);
  assert.equal(r.knock('y', 'Lou'), 'in');
  assert.ok(r.people.has('y') && !r.people.has('x') && r.waiting.length === 1);
});
test('only so many people can wait', () => {
  const r = room();
  for (let i = 0; i < LIMITS.waiting; i++) r.knock('w' + i, 'Kim');
  assert.equal(r.knock('x', 'Kim'), 'full');
});
test('only the host removes people, and never themselves', () => {
  const r = room();
  assert.ok(!r.kick('g', 'k') && !r.kick('h', 'h') && !r.kick('h', 'nobody'));
  assert.ok(r.kick('h', 'g') && !r.people.has('g'));
});
test('nobody can pass for somebody else', () => {
  const r = room(), name = (id, n) => { r.join(id, n); return r.people.get(id).name; };
  assert.equal(name('1', 'host'), 'host 2');
  assert.equal(name('2', 'Ho\u200bst').replace('\u200b', ''), 'Host 3');
  assert.equal(name('3', 'Kim (host)'), 'Kim host');
  assert.equal(name('4', '\u200b'), 'Guest');
  assert.equal(name('5', 'x'.repeat(30)).length, LIMITS.name);
  assert.ok(name('6', 'x'.repeat(30)).length <= LIMITS.name && r.people.get('6').name !== r.people.get('5').name);
  r.knock('7', 'Zoe'); r.knock('8', 'Zoe');
  assert.deepEqual(r.waiting.map((p) => p.name), ['Zoe', 'Zoe 2']);
});

/* ----- chat ----- */

test('a message is cleaned, cut and signed by the host, not by its sender', () => {
  const r = room(), { line } = r.say('g', ' a\u202e\n<b>' + 'c'.repeat(999), 5);
  assert.ok(line.text.startsWith('a <b>c') && line.text.length === LIMITS.message);
  assert.deepEqual([line.by, line.name, line.at, line.kind], ['g', 'Guest A', 5, 'chat']);
  assert.ok(r.say('g', ' \n ', 6).error);
});
test('nobody can flood the chat, and one person does not slow down another', () => {
  const r = room();
  for (let i = 0; i < LIMITS.burst; i++) assert.ok(r.say('g', 'x', i).line);
  assert.ok(r.say('g', 'x', 100).error);
  assert.ok(r.say('k', 'x', 100).line);
  assert.ok(r.say('g', 'x', LIMITS.burstTime + 100).line);
});

/* ----- ready check ----- */

test('a ready check opens the first video and ends when everybody is ready', () => {
  const r = room(); r.add('g', YT + 1);
  assert.deepEqual(r.ask('h'), {});
  assert.match(r.current.url, /v=1$/);
  assert.deepEqual(r.snapshot().check, { ready: ['h'] });
  r.setReady('g', true); assert.equal(r.settle(), false);
  r.setReady('g', false); r.setReady('k', true); assert.equal(r.settle(), false);
  r.setReady('g', true); assert.equal(r.settle(), true);
  assert.equal(r.check, null);
  assert.equal(r.settle(), false);
});
test('a ready check in the middle keeps the video', () => {
  const r = room(); r.add('g', YT + 1); r.add('g', YT + 2); r.next('h');
  r.ask('h');
  assert.ok(/v=1$/.test(r.current.url) && r.queue.length === 1);
});
test('there is nothing to ask without a video or without guests', () => {
  assert.ok(room().ask('h').error);
  const alone = new RoomState('h', 'Host'); alone.add('h', YT + 1);
  assert.ok(alone.ask('h').error && !alone.current);
});
test('a ready check waits for newcomers but not for people who left', () => {
  const r = room(); r.add('g', YT + 1); r.ask('h'); r.setReady('g', true);
  r.join('n', 'New'); r.leave('k'); assert.equal(r.settle(), false);
  r.leave('n'); assert.equal(r.settle(), true);
});
test('if all guests leave during a ready check, nothing starts', () => {
  const r = room(); r.add('g', YT + 1); r.ask('h'); r.leave('g'); r.leave('k');
  assert.equal(r.settle(), false);
  assert.equal(r.check, null);
});
test('the host can start without the rest, and another video ends the check', () => {
  const r = room(); r.add('g', YT + 1); r.add('g', YT + 2); r.ask('h');
  r.setControl('h', 'g', false);
  assert.ok(!r.startNow('g') && r.startNow('h') && !r.check);
  r.ask('h'); r.next('h');
  assert.equal(r.check, null);
  assert.equal(r.setReady('g', true), false);
});

/* ----- control of the video ----- */

const playing = () => { const r = room(); r.add('g', YT + 1); r.next('h'); return r; };
test('everybody can pause, jump and change the speed from the start', () => {
  const r = playing(), id = r.current.id;
  assert.deepEqual(r.steer('g', { id, playing: false }, 0), { act: { playing: false } });
  assert.deepEqual(r.steer('k', { id, pos: 90, rate: 1.5 }, 0), { act: { pos: 90, rate: 1.5 } });
  assert.ok(r.steer('nobody', { id, playing: false }, 0).error);
});
test('the host takes control from one person and gives it back', () => {
  const r = playing(), id = r.current.id;
  assert.ok(!r.setControl('g', 'k', false) && !r.setControl('h', 'h', false) && !r.setControl('h', 'nobody', false));
  assert.ok(r.setControl('h', 'g', false));
  assert.ok(r.steer('g', { id, playing: false }, 0).error && r.steer('k', { id, playing: false }, 0).act);
  assert.ok(!r.setControl('g', 'g', true) && r.setControl('h', 'g', true) && r.can('g'));
});
test('the host takes control from everybody and gives it back, also for people who arrive later', () => {
  const r = room();
  assert.equal(r.setControlAll('g', false), false);
  r.setControlAll('h', false); r.join('n', 'New');
  assert.deepEqual(['h', 'g', 'k', 'n'].map((i) => r.can(i)), [true, false, false, false]);
  r.setControlAll('h', true); r.join('m', 'Newer');
  assert.ok(['h', 'g', 'k', 'n', 'm'].every((i) => r.can(i)));
});
test('nonsense, the previous video and a ready check change nothing', () => {
  const r = playing(), id = r.current.id;
  for (const m of [{}, { id: 'v99', playing: true }, { id }, { id, playing: 'yes', pos: -1, rate: 99 }, { id, pos: NaN }, { id, pos: '5' }]) assert.deepEqual(r.steer('g', m, 0), {});
  r.ask('g');
  assert.deepEqual(r.steer('g', { id, playing: true }, 0), {});
});
test('nobody can shake the video without end', () => {
  const r = playing(), id = r.current.id;
  for (let i = 0; i < LIMITS.steps; i++) assert.ok(r.steer('g', { id, pos: i }, i).act);
  assert.ok(r.steer('g', { id, pos: 1 }, 100).error);
  assert.ok(r.steer('k', { id, pos: 1 }, 100).act && r.steer('g', { id, pos: 1 }, LIMITS.burstTime + 100).act);
});
test('two people who press Next together skip one video', () => {
  const r = playing(), id = r.current.id; r.add('g', YT + 2); r.add('g', YT + 3);
  assert.ok(r.next('g', id)); assert.equal(r.next('k', id), false);
  assert.match(r.current.url, /v=2$/);
});
test('a guest who asks for a ready check is the one who is ready, not the host', () => {
  const r = playing(); r.ask('g');
  assert.deepEqual(r.check.ready, ['g']);
  r.setReady('k', true); assert.equal(r.settle(), false);
  r.setReady('h', true); assert.equal(r.settle(), true);
});
test('a video can be played at once, from a position, but not past the approval or without control', () => {
  const r = room(); r.add('k', YT + 0);
  assert.equal(r.add('g', YT + 1, { now: true, pos: 75 }).status, 'playing');
  assert.deepEqual([r.current.start, r.queue.length], [75, 1]);
  assert.equal(r.add('g', 'https://example.com/1', { now: true }).status, 'pending');
  r.setControl('h', 'g', false);
  assert.equal(r.add('g', YT + 2, { now: true }).status, 'queued');
  assert.match(r.current.url, /v=1$/);
  assert.equal(r.add('h', YT + 3, { now: true, pos: 'x' }).item.start, 0);
});
