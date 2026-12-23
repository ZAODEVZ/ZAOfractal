// Fractal room logic and /join headers (ORD-2428). No DOM, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  initialState, goTo, toggle, reset, next, nextLabel, moveRank, setNames, remaining, cleanNames,
  encodeState, decodeState, acceptFromHost, jaasOptions, jaasScriptUrl, inviteLink, readInvite, CONTROLS, MAX_PEOPLE,
} from '../src/lib/room.ts';
import { INTRO_MS, PRESENTER_MS } from '../src/lib/join.ts';

const SIX = ['Host', 'Member 2', 'Member 3', 'Member 4', 'Member 5', 'Member 6'];
const ROOM = 'zao-fractal-g2-abcdefghjkmn';

test('stages: intros 1 minute, presentations 4 minutes, then ranking; up to 6 people', () => {
  let s = initialState([...SIX, 'Seventh']);
  assert.equal(s.names.length, MAX_PEOPLE);
  assert.equal(remaining(s, 0), INTRO_MS);
  for (let i = 0; i < 5; i++) s = next(s);
  assert.equal(s.who, 5);
  assert.equal(nextLabel(s), 'Start presentations');
  s = next(s);
  assert.equal(s.stage, 1);
  assert.equal(s.who, 0);
  assert.equal(remaining(s, 0), PRESENTER_MS);
  for (let i = 0; i < 5; i++) s = next(s);
  assert.equal(nextLabel(s), 'Go to ranking');
  s = next(s);
  assert.equal(s.stage, 2);
  assert.equal(next(s), s, 'nothing after ranking');
});

test('the clock starts, pauses, finishes and resets like the old timers', () => {
  let s = initialState(SIX);
  s = toggle(s, 1000);
  assert.equal(s.endsAt, 1000 + INTRO_MS);
  assert.equal(remaining(s, 11_000), 50_000);
  s = toggle(s, 11_000);
  assert.equal(s.endsAt, null);
  assert.equal(remaining(s, 999_999), 50_000, 'paused time does not move');
  s = toggle(s, 20_000);
  assert.equal(remaining(s, 30_000), 40_000);
  assert.equal(remaining(s, 500_000), 0, 'never negative');
  const done = { ...s, left: 0, endsAt: null };
  assert.equal(toggle(done, 600_000), done, 'start after time is up does nothing');
  assert.equal(remaining(reset(done), 0), INTRO_MS);
});

test('every change increases seq, so an older message never overwrites a newer one', () => {
  const a = initialState(SIX);
  const b = next(a);
  const c = moveRank(b, 0, 1);
  assert.ok(a.seq < b.seq && b.seq < c.seq);
  assert.deepEqual(c.rank.slice(0, 2), [1, 0]);
  assert.equal(moveRank(c, 0, -1), c, 'cannot move above the top');
  assert.equal(moveRank(c, 5, 1), c, 'cannot move below the bottom');
});

test('people joining or leaving keep the ranking order of those still here', () => {
  let s = moveRank(initialState(['A', 'B', 'C']), 2, -1); // A C B
  s = setNames(s, ['A', 'B', 'C', 'D']);
  assert.deepEqual(s.rank.map((i) => s.names[i]), ['A', 'C', 'B', 'D']);
  s = setNames(s, ['A', 'B', 'D']);
  assert.deepEqual(s.rank.map((i) => s.names[i]), ['A', 'B', 'D']);
});

test('when the current speaker leaves, the position is kept instead of jumping to the first', () => {
  const ids = (list) => list.map((x) => ({ id: x, name: x }));
  let s = goTo(setNames(initialState([]), ids(['A', 'B', 'C', 'D'])), 1, 2);
  s = setNames(s, ids(['A', 'B', 'D']));
  assert.equal(s.who, 2);
  assert.equal(s.names[s.who], 'D');
  s = setNames(s, ids(['A', 'B']));
  assert.equal(s.who, 1, 'clamped to the list length');
});

test('editing a typed name keeps the speaker and the ranking where they were', () => {
  let s = goTo(initialState(['Al', 'Bo', 'Cy', 'Di']), 1, 2);
  s = moveRank(s, 2, -1); // Cy second
  s = setNames(s, ['Al', 'Bo', 'Cyn', 'Di']);
  assert.equal(s.who, 2);
  assert.deepEqual(s.rank.map((i) => s.names[i]), ['Al', 'Cyn', 'Bo', 'Di']);
});

test('a long name cut at a space is still clean, so guests accept it', () => {
  const [name] = cleanNames(['a'.repeat(39) + ' bcd']);
  assert.equal(name, 'a'.repeat(39));
  assert.notEqual(decodeState(encodeState(initialState(['a'.repeat(39) + ' bcd']))), null);
});

test('names are cleaned', () => {
  assert.deepEqual(cleanNames(['  Ann ', '', '<x>', 'y'.repeat(60)]), ['Ann', 'x', 'y'.repeat(40)]);
});

test('shared state: round trip, and only the host can change what guests see', () => {
  const host = next(initialState(SIX));
  const msg = encodeState(host);
  assert.deepEqual(decodeState(msg), host);
  const guest = initialState(SIX);
  assert.deepEqual(acceptFromHost(guest, decodeState(msg), 'h1', 'h1'), host, 'from the host: applied');
  assert.equal(acceptFromHost(guest, decodeState(msg), 'x9', 'h1'), guest, 'from anyone else: ignored');
  assert.equal(acceptFromHost(guest, decodeState(msg), 'h1', null), guest, 'no known host: ignored');
  assert.equal(acceptFromHost(host, decodeState(encodeState(guest)), 'h1', 'h1'), host, 'an older message: ignored');
});

test('shared state: malformed messages are dropped', () => {
  const good = JSON.parse(encodeState(initialState(SIX)).slice('zao-fractal-room:'.length));
  const bad = [
    'hello', 'zao-fractal-room:{', 'zao-fractal-room:null',
    { ...good, v: 2 }, { ...good, stage: 3 }, { ...good, who: 9 }, { ...good, rank: [0, 0, 1, 2, 3, 4] },
    { ...good, names: ['<b>x</b>', ...good.names.slice(1)] }, { ...good, left: -1 }, { ...good, seq: 1.5 },
    { ...good, names: [...good.names, 'seventh'], rank: [0, 1, 2, 3, 4, 5, 6] },
  ];
  for (const b of bad) assert.equal(decodeState(typeof b === 'string' ? b : 'zao-fractal-room:' + JSON.stringify(b)), null, JSON.stringify(b).slice(0, 60));
  assert.equal(decodeState('zao-fractal-room:' + 'x'.repeat(5000)), null);
});

test('video: JaaS on 8x8.vc, never meet.jit.si, our own buttons drive the call', () => {
  const app = 'vpaas-magic-cookie-test';
  assert.equal(jaasScriptUrl(app), 'https://8x8.vc/vpaas-magic-cookie-test/external_api.js');
  const o = jaasOptions(app, ROOM, 'jwt', 'Ann', null);
  assert.equal(o.roomName, `${app}/${ROOM}`);
  assert.deepEqual(o.configOverwrite.toolbarButtons, []);
  assert.equal(o.configOverwrite.fileRecordingsEnabled, false);
  assert.equal(o.configOverwrite.liveStreamingEnabled, false);
  assert.deepEqual(CONTROLS.map((c) => c.cmd), ['toggleAudio', 'toggleVideo', 'toggleShareScreen', 'toggleRaiseHand']);
  const src = fs.readFileSync(path.resolve(import.meta.dirname, '../src/lib/room.ts'), 'utf8');
  assert.doesNotMatch(src, /meet\.jit\.si/);
});

test('room links: the invite rides in the fragment, and only well-formed ones are read', () => {
  const link = inviteLink('https://fractal.thezao.com', ROOM, 'aa.bb.cc');
  assert.equal(link, `https://fractal.thezao.com/join#room=${ROOM}&invite=aa.bb.cc`);
  assert.deepEqual(readInvite(new URL(link).hash), { room: ROOM, invite: 'aa.bb.cc' });
  for (const h of ['', '#room=x&invite=a.b.c', `#room=${ROOM}`, `#room=${ROOM}&invite=<script>`, `#room=${ROOM}&invite=a.b`]) assert.equal(readInvite(h), null, h);
});

// ---- headers: camera, microphone and 8x8 frames on /join only ----
const vercel = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../vercel.json'), 'utf8'));
// Vercel sources are path-to-regexp 6 patterns. These two read the same as plain RegExp, which is checked against
// path-to-regexp 6.1.0 by hand. Vercel itself rejects a bare modifier such as /join/? (invalid-route-source-pattern).
const rulesFor = (p) => vercel.headers.filter((r) => new RegExp('^' + r.source + '$').test(p));
const headersFor = (p) => Object.fromEntries(rulesFor(p).flatMap((r) => r.headers.map((h) => [h.key, h.value])));

test('/join and /join/ match exactly one rule, the room rule', () => {
  for (const p of ['/join', '/join/']) {
    const rules = rulesFor(p);
    assert.equal(rules.length, 1, p);
    const h = headersFor(p);
    assert.match(h['Permissions-Policy'], /camera=\(self "https:\/\/8x8\.vc"\)/);
    assert.match(h['Permissions-Policy'], /microphone=\(self "https:\/\/8x8\.vc"\)/);
    assert.match(h['Content-Security-Policy'], /frame-src https:\/\/8x8\.vc;/);
    assert.match(h['Content-Security-Policy'], /script-src 'self' 'wasm-unsafe-eval' https:\/\/8x8\.vc;/);
    assert.doesNotMatch(h['Content-Security-Policy'], /meet\.jit\.si/);
    assert.equal(h['X-Frame-Options'], 'SAMEORIGIN');
  }
});

test('every other page still blocks camera, microphone and outside frames', () => {
  for (const p of ['/', '/people', '/join-us', '/joined', '/join/x', '/whitepaper/join', '/api/room-token', '/_astro/x.js']) {
    const rules = rulesFor(p);
    assert.equal(rules.length, 1, p);
    const h = headersFor(p);
    assert.match(h['Permissions-Policy'], /camera=\(\), microphone=\(\)/, p);
    assert.doesNotMatch(h['Content-Security-Policy'], /8x8|frame-src/, p);
  }
});

test('fallback: Copy room link points at the new-tab room, not the first room', async () => {
  const { shareTarget } = await import('../src/lib/room.ts');
  const { roomUrl } = await import('../src/lib/join.ts');
  const invite = inviteLink('https://example.test', ROOM, 'a.b.c');
  assert.equal(shareTarget(false, invite, roomUrl(ROOM)), invite);
  assert.equal(shareTarget(true, invite, roomUrl(ROOM)), 'https://meet.jit.si/' + ROOM);
  // The page wires it: showFallback retargets the shared link to the same room as the new-tab button.
  const page = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'pages', 'join.astro'), 'utf8');
  const body = page.slice(page.indexOf('function showFallback('), page.indexOf('$(\'fr-names\').addEventListener'));
  assert.match(body, /fr-newtab'\)\.href = roomUrl\(room\)/);
  assert.match(body, /shareLink = shareTarget\(true, shareLink, roomUrl\(room\)\)/);
});

test('the hosting text is the one the server checks (same literal in api/_room.test.mjs)', async () => {
  const { buildHostMessage } = await import('../src/lib/room.ts');
  assert.equal(
    buildHostMessage('h.example', 'zao-fractal-g2-abcdefghjkmn', '0xA', 'n', 't'),
    'h.example asks you to sign in as the host of a ZAO Fractal video room.\n\nThis reads your ZAO Respect balance and works once, for the room below. It is free and sends no transaction.\n\nRoom: zao-fractal-g2-abcdefghjkmn\nAddress: 0xA\nNonce: n\nIssued At: t',
  );
});
