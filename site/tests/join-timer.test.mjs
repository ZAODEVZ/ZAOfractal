import test from 'node:test';
import assert from 'node:assert/strict';
import { INTRO_MS, PRESENTER_MS, createTimer, formatClock, randomSuffix, roomName, roomUrl } from '../src/lib/join.ts';

test('durations are 1 and 4 minutes', () => {
  assert.equal(INTRO_MS, 60_000);
  assert.equal(PRESENTER_MS, 240_000);
});

test('formatClock', () => {
  assert.equal(formatClock(240_000), '4:00');
  assert.equal(formatClock(59_001), '1:00');
  assert.equal(formatClock(61_000), '1:01');
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(-5), '0:00');
});

test('timer counts down, pauses and resumes', () => {
  const t = createTimer(PRESENTER_MS);
  assert.equal(t.remaining(0), 240_000);
  t.start(1000);
  assert.ok(t.isRunning());
  assert.equal(t.remaining(11_000), 230_000);
  t.pause(11_000);
  assert.equal(t.remaining(500_000), 230_000);
  t.start(600_000);
  assert.equal(t.remaining(610_000), 220_000);
});

test('timer warns in the last 30s, finishes at zero, never goes negative', () => {
  const t = createTimer(INTRO_MS);
  t.start(0);
  assert.equal(t.isWarning(29_999), false);
  assert.equal(t.isWarning(30_000), true);
  assert.equal(t.isDone(59_999), false);
  assert.equal(t.isDone(60_000), true);
  assert.equal(t.remaining(90_000), 0);
  assert.equal(t.isWarning(60_000), false);
});

test('reset restores full time; start after done is a no-op', () => {
  const t = createTimer(INTRO_MS);
  t.start(0);
  t.pause(60_000);
  t.start(70_000);
  assert.equal(t.isRunning(), false);
  t.reset();
  assert.equal(t.remaining(0), INTRO_MS);
});

test('double start does not shift the start time', () => {
  const t = createTimer(INTRO_MS);
  t.start(0);
  t.start(10_000);
  assert.equal(t.remaining(20_000), 40_000);
});

test('room names are hard to guess and carry no fixed secret', () => {
  const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
  const a = randomSuffix(rnd);
  const b = randomSuffix(rnd);
  assert.match(a, /^[a-z2-9]{12}$/);
  assert.notEqual(a, b);
  assert.equal(roomName(3, 'abc'), 'zao-fractal-g3-abc');
  assert.equal(roomUrl('zao-fractal-g3-abc'), 'https://meet.jit.si/zao-fractal-g3-abc');
});

test('suffix survives biased bytes (rejection sampling)', () => {
  let call = 0;
  const rnd = (n) => new Uint8Array(n).fill(call++ === 0 ? 255 : 0);
  assert.equal(randomSuffix(rnd), 'a'.repeat(12));
});
