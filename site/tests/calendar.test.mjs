// The fractal calendar data and the .ics it builds (no build needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS, toICS, nextStart, nyLocal, icsText } from '../src/lib/calendar.ts';

test('every event has a link, a title and a known zone', () => {
  for (const e of EVENTS) {
    assert.match(e.link, /^https:\/\//, e.id);
    assert.ok(e.title && e.where && e.note, e.id);
    assert.ok(e.zone === 'ny' || e.zone === 'utc', e.id);
  }
  assert.equal(new Set(EVENTS.map((e) => e.id)).size, EVENTS.length);
});

test('the ZAO Fractal starts at 6pm New York', () => {
  const z = EVENTS.find((e) => e.id === 'zao-fractal');
  assert.equal(nyLocal(z.startMs), '20261221T180000');
});

test('the ZAO Fractal stays 6pm New York after daylight saving starts', () => {
  const z = EVENTS.find((e) => e.id === 'zao-fractal');
  const s = nextStart(z, Date.UTC(2027, 3, 1)); // 1 Apr 2027, EDT
  assert.equal(nyLocal(s).slice(9, 13), '1800');
  assert.equal(new Date(s).getUTCDay(), 1, 'a Monday');
});

test('a one-off event is dropped once it is over', () => {
  const r = EVENTS.find((e) => !e.weekly);
  assert.equal(nextStart(r, r.startMs + 10 * 60_000), null);
  assert.equal(nextStart(r, r.startMs - 1000), r.startMs);
});

test('the .ics is valid enough for calendar apps', () => {
  const ics = toICS();
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, EVENTS.length);
  assert.match(ics, /DTSTART;TZID=America\/New_York:20261221T180000/);
  assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=TH/);
  for (const line of ics.split('\r\n')) assert.ok(line.length <= 75, line);
  assert.ok(!ics.includes('\u2014'), 'no em dash');
});

test('ics text escaping', () => {
  assert.equal(icsText('a, b; c\nd'), 'a\\, b\\; c\\nd');
});
