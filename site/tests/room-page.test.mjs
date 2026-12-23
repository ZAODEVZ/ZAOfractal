// Runs the real <script> of join.astro against a fake page, a fake video API and a
// virtual clock. No network, no video service, no wallet.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { pathToFileURL } from 'node:url';

const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'pages', 'join.astro'), 'utf8');
const script = stripTypeScriptTypes(src.match(/<script>([\s\S]*?)<\/script>/)[1]).replace(
  /import\s*(\{[^}]*\})\s*from\s*'\.\.\/lib\/([^']+)';/g,
  (_, names, file) => `const ${names} = await import('${pathToFileURL(path.join(import.meta.dirname, '..', 'src', 'lib', file))}');`,
);
const run = Object.getPrototypeOf(async () => {}).constructor(
  'document', 'window', 'location', 'navigator', 'fetch', 'setTimeout', 'clearTimeout', 'setInterval', 'Date', script,
);

const ROOM = 'zao-fractal-g2-abcdefghjkmn';
const tick = () => new Promise((r) => setImmediate(r));

function element() {
  const listeners = {};
  const el = {
    hidden: false, value: '', textContent: '', disabled: false, dataset: {}, children: [], attrs: {},
    classList: { add() {}, toggle() {} },
    addEventListener: (type, fn) => (listeners[type] = fn),
    fire: (type) => listeners[type]?.(),
    setAttribute: (k, v) => (el.attrs[k] = v),
    append: (...c) => el.children.push(...c),
    replaceChildren: (...c) => (el.children = c),
    focus() {},
  };
  return el;
}

/** A virtual clock shared by every page in one test. */
function clock() {
  let now = 1_000_000;
  let timers = [];
  let ids = 0;
  const add = (fn, ms, every) => (timers.push({ id: ++ids, fn, at: now + ms, every }), ids);
  return {
    Date: class extends Date { static now() { return now; } },
    setTimeout: (fn, ms) => add(fn, ms, 0),
    setInterval: (fn, ms) => add(fn, ms, ms),
    clearTimeout: (id) => (timers = timers.filter((t) => t.id !== id)),
    async advance(ms, each) {
      for (const end = now + ms; now < end; ) {
        now += 250;
        for (const t of timers.filter((t) => t.at <= now)) {
          if (t.every) t.at += t.every;
          else timers = timers.filter((x) => x !== t);
          t.fn();
          await tick();
        }
        each?.();
      }
    },
  };
}

/** The call: who is in it, and text messages from one participant to the others. */
function call() {
  const members = [];
  const apis = new Map();
  return {
    members,
    apis,
    send(from, text) {
      if (!apis.has(from)) return;
      for (const [id, api] of apis) if (id !== from) api.emit('endpointTextMessageReceived', { data: { senderInfo: { id: from }, eventData: { text } } });
    },
  };
}

async function openPage({ time, room, id, name, host = false, devices, load = true, before }) {
  const els = {};
  const $ = (i) => (els[i] ??= element());
  let tag;
  const document = { getElementById: $, createElement: element, querySelector: () => null, activeElement: null, head: { append: (s) => (tag = s) } };
  const window = { ethereum: { request: async ({ method }) => (method === 'eth_requestAccounts' ? ['0x' + '1'.repeat(40)] : '0xsynthetic') } };
  const location = { hash: host ? '' : `#room=${ROOM}&invite=a.b.c`, host: 'example.test', origin: 'https://example.test', reloads: 0, reload: () => location.reloads++ };
  const fetch = async (_url, init) => ({
    ok: true,
    json: async () => (JSON.parse(init.body).mode === 'status' ? { configured: true } : { appId: 'test-app', jwt: 'x.y.z', invite: 'a.b.c' }),
  });
  await run(document, window, location, { clipboard: {}, mediaDevices: devices }, fetch, time.setTimeout, time.clearTimeout, time.setInterval, time.Date);
  $('fr-name').value = name;
  await before?.($);
  $(host ? 'fr-host-go' : 'fr-join-group').fire('click');
  for (let i = 0; i < 5; i++) await tick();

  const listeners = {};
  const api = {
    addListener: (type, fn) => (listeners[type] = fn),
    emit: (type, e) => listeners[type]?.(e),
    executeCommand: (cmd, _to, text) => cmd === 'sendEndpointTextMessage' && room.send(id, text),
    getRoomsInfo: async () => ({ rooms: [{ isMainRoom: true, participants: room.members.slice() }] }),
    dispose: () => room.apis.delete(id),
  };
  let built = 0;
  window.JitsiMeetExternalAPI = function () { built++; return api; };
  room.members.push({ id, displayName: name || (host ? 'Host' : 'Guest'), role: host ? 'moderator' : 'participant' });
  room.apis.set(id, api);
  if (load) {
    tag.onload();
    api.emit('videoConferenceJoined');
    for (const other of room.apis.values()) if (other !== api) other.emit('participantJoined');
    await tick();
  }

  return {
    $,
    api,
    tag,
    location,
    built: () => built,
    order: () => $('fr-order').children.map((li) => li.children[0].children[1].textContent),
    ranks: () => $('fr-ranks').children.map((li) => li.children[1].textContent),
    rankDown: (i) => $('fr-ranks').children[i].children[3].fire('click'),
  };
}

test('two people with the same name: guests still follow the host, and everyone stays in the ranking', async () => {
  const time = clock();
  const room = call();
  const host = await openPage({ time, room, id: 'h1', name: 'Ann', host: true });
  const g1 = await openPage({ time, room, id: 'g1', name: 'Guest' });
  await openPage({ time, room, id: 'g2', name: 'Guest' });
  await openPage({ time, room, id: 'g3', name: 'Bo' });
  await time.advance(5_000);

  host.$('fr-next').fire('click');
  host.$('fr-next').fire('click'); // the second Guest is speaking
  host.$('fr-toggle').fire('click');
  assert.equal(g1.$('fr-speaker').textContent, 'Guest', 'the guest sees the host\u2019s speaker');
  assert.equal(g1.$('fr-toggle').textContent, 'Pause', 'the guest sees the host\u2019s running timer');

  host.rankDown(0); // Ann below the first Guest
  await time.advance(20_000); // at least one people refresh
  assert.deepEqual(host.ranks(), ['Guest', 'Ann', 'Guest', 'Bo']);
  assert.deepEqual(g1.ranks(), host.ranks());
  const now = host.$('fr-order').children.map((li) => li.children[0].attrs['aria-current']);
  assert.deepEqual(now, ['false', 'false', 'true', 'false'], 'the second Guest is still the speaker after a refresh');
});

test('a host who changes nothing is not reported as missing', async () => {
  const time = clock();
  const room = call();
  await openPage({ time, room, id: 'h1', name: 'Ann', host: true });
  await time.advance(2_000); // people never join on the same tick
  const guest = await openPage({ time, room, id: 'g1', name: 'Bo' });
  await time.advance(5_000);
  const seen = new Set();
  await time.advance(60_000, () => seen.add(guest.$('fr-sync').textContent));
  assert.deepEqual([...seen], ['Showing the host\u2019s timer and speaker.']);

  room.apis.delete('h1'); // the host really goes quiet
  room.apis.get('g1').emit('endpointTextMessageReceived', { data: { senderInfo: { id: 'x9' }, eventData: { text: 'hello' } } });
  await time.advance(20_000);
  assert.match(guest.$('fr-sync').textContent, /^Waiting for the host/);
});

for (const host of [true, false]) {
  test(`a fatal video error after joining shows the fallback (${host ? 'host' : 'guest'})`, async () => {
    const time = clock();
    const room = call();
    const page = await openPage({ time, room, id: 'p1', name: 'Ann', host });
    await time.advance(25_000);
    page.api.emit('errorOccurred', { error: { isFatal: false } });
    assert.equal(page.$('fr-videobox').children.length, 0);
    assert.notEqual(page.$('fr-fallback-why').textContent.slice(0, 5), 'The v', 'a non-fatal error changes nothing');

    page.api.emit('errorOccurred', { error: { isFatal: true } });
    assert.match(page.$('fr-fallback-why').textContent, /^The video stopped\./);
    assert.equal(page.$('fr-fallback').hidden, false);
    assert.equal(page.$('fr-controls').hidden, true);
    assert.match(page.$('fr-newtab').href, /^https:\/\/meet\.jit\.si\/zao-fractal-g/);
    assert.equal(room.apis.size, 0, 'the dead call is disposed');
  });
}

/** getUserMedia that resolves only when the test says so. */
function camera() {
  const asks = [];
  return {
    asks,
    getUserMedia: () => new Promise((resolve) => asks.push(() => {
      const track = { enabled: true, stopped: false, stop: () => (track.stopped = true) };
      const stream = { track, getTracks: () => [track], getAudioTracks: () => [track], getVideoTracks: () => [track] };
      resolve(stream);
      return stream;
    })),
  };
}

test('a camera check that finishes after joining is stopped and never attached', async () => {
  const devices = camera();
  const page = await openPage({ time: clock(), room: call(), id: 'g1', name: 'Bo', devices, before: ($) => void $('fr-cam-check').fire('click') });
  const stream = devices.asks[0]();
  await tick();
  assert.equal(stream.track.stopped, true);
  assert.equal(page.$('fr-cam').srcObject ?? null, null);
});

test('overlapping camera checks: only the newest stream stays live, and joining stops it', async () => {
  const devices = camera();
  let first, second;
  await openPage({
    time: clock(), room: call(), id: 'g1', name: 'Bo', devices,
    before: async ($) => {
      $('fr-cam-check').fire('click');
      $('fr-cam-check').fire('click');
      second = devices.asks[1]();
      await tick();
      first = devices.asks[0]();
      await tick();
      assert.equal(first.track.stopped, true, 'the older stream is discarded');
      assert.equal(second.track.stopped, false);
      assert.equal($('fr-cam').srcObject, second);
    },
  });
  assert.equal(second.track.stopped, true);
});

for (const late of ['onload', 'onerror']) {
  test(`after the 20 second fallback, a late ${late} changes nothing`, async () => {
    const time = clock();
    const room = call();
    const page = await openPage({ time, room, id: 'g1', name: 'Bo', load: false });
    await time.advance(21_000);
    const why = page.$('fr-fallback-why').textContent;
    assert.match(why, /did not connect within 20 seconds/);
    room.apis.delete('g1');
    page.tag[late]();
    await tick();
    assert.equal(page.$('fr-fallback-why').textContent, why);
    assert.equal(page.built(), 0, 'no embedded call is made after the fallback');
  });
}

test('a fatal error before joining keeps its own message', async () => {
  const time = clock();
  const page = await openPage({ time, room: call(), id: 'g1', name: 'Bo', load: false });
  page.tag.onload();
  page.api.emit('errorOccurred', { error: { isFatal: true } });
  await time.advance(25_000);
  assert.match(page.$('fr-fallback-why').textContent, /^The video stopped\./);
});

test('an older participant list that answers late is ignored', async () => {
  const time = clock();
  const room = call();
  const host = await openPage({ time, room, id: 'h1', name: 'Ann', host: true });
  const guest = await openPage({ time, room, id: 'g1', name: 'Bo' });
  for (const page of [host, guest]) {
    const asks = [];
    page.api.getRoomsInfo = () => new Promise((resolve) => asks.push((list) => resolve({ rooms: [{ isMainRoom: true, participants: list }] })));
    const two = room.members.slice(0, 2);
    const three = [...two, { id: 'g2', displayName: 'Cy', role: 'participant' }];
    page.api.emit('participantJoined'); // older ask
    page.api.emit('participantJoined'); // newer ask
    asks[1](three);
    await tick();
    asks[0](two);
    await tick();
  }
  await time.advance(5_000);
  assert.deepEqual(host.order(), ['Ann', 'Bo', 'Cy']);
  assert.deepEqual(guest.order(), ['Ann', 'Bo', 'Cy']);
});

test('a participant list that answers after the fallback does not replace the typed names', async () => {
  const time = clock();
  const page = await openPage({ time, room: call(), id: 'h1', name: 'Ann', host: true });
  let answer;
  page.api.getRoomsInfo = () => new Promise((resolve) => (answer = resolve));
  page.api.emit('participantJoined');
  page.api.emit('errorOccurred', { error: { isFatal: true } });
  answer({ rooms: [{ isMainRoom: true, participants: [{ id: 'x', displayName: 'Stale' }] }] });
  await tick();
  assert.deepEqual(page.order(), ['Ann']);
});

for (const host of [true, false]) {
  test(`after a mid-call video failure, ${host ? 'the host is not' : 'a guest is'} offered a reload to rejoin`, async () => {
    const page = await openPage({ time: clock(), room: call(), id: 'p1', name: 'Ann', host });
    page.$('fr-rejoin').hidden = true; // as in the markup
    page.api.emit('errorOccurred', { error: { isFatal: true } });
    assert.equal(page.$('fr-rejoin').hidden, host);
    if (!host) {
      page.$('fr-rejoin').fire('click');
      assert.equal(page.location.reloads, 1);
    }
  });
}

/** A page with nothing answered yet: every token request and wallet prompt waits for the test. */
async function waitingPage({ invited }) {
  const els = {};
  const $ = (i) => (els[i] ??= element());
  const frames = [];
  const asks = { wallet: [], fetch: [] };
  const document = { getElementById: $, createElement: element, querySelector: () => null, activeElement: null, head: { append: (s) => frames.push(s) } };
  const window = { ethereum: { request: ({ method }) => new Promise((resolve, reject) => asks.wallet.push({ method, resolve, reject })) } };
  const location = { hash: invited ? `#room=${ROOM}&invite=a.b.c` : '', host: 'example.test', origin: 'https://example.test' };
  const fetch = (_url, init) => new Promise((resolve) => asks.fetch.push({ body: JSON.parse(init.body), reply: (ok, json) => resolve({ ok, json: async () => json }) }));
  const time = clock();
  await run(document, window, location, { clipboard: {} }, fetch, time.setTimeout, time.clearTimeout, time.setInterval, time.Date);
  const press = async (id) => {
    $(id).fire('click');
    await tick();
  };
  return { $, asks, frames, press };
}
const grant = { appId: 'test-app', jwt: 'x.y.z', invite: 'a.b.c' };

test('pressing Join and Make my room again while waiting makes one request and one video frame', async () => {
  const page = await waitingPage({ invited: true });
  await page.press('fr-host-go');
  await page.press('fr-host-go');
  await page.press('fr-join-group');
  assert.equal(page.asks.fetch.length, 1, 'one status request');
  page.asks.fetch[0].reply(true, { configured: true });
  await tick();
  await page.press('fr-host-go'); // the wallet prompt is waiting
  await page.press('fr-join-group');
  assert.equal(page.asks.wallet.length, 1, 'one wallet prompt');
  assert.equal(page.asks.fetch.length, 1);
  assert.equal(page.$('fr-join-group').disabled, true);
  page.asks.wallet[0].resolve(['0x' + '1'.repeat(40)]);
  await tick();
  page.asks.wallet[1].resolve('0xsynthetic');
  await tick();
  assert.match(page.asks.fetch[1].body.message, new RegExp('\\nRoom: ' + page.asks.fetch[1].body.room + '\\n'), 'the signed text names the room asked for');
  page.asks.fetch[1].reply(true, grant);
  await tick();
  await page.press('fr-join-group'); // already in the room
  assert.equal(page.asks.fetch.length, 2);
  assert.equal(page.frames.length, 1);
});

test('after a refused Join the buttons work again, and the room is entered once', async () => {
  const page = await waitingPage({ invited: true });
  await page.press('fr-join-group');
  page.asks.fetch[0].reply(true, { configured: true });
  await tick();
  page.asks.fetch[1].reply(false, { error: 'Too many tries.' });
  await tick();
  assert.equal(page.$('fr-join-status').textContent, 'Too many tries.');
  assert.equal(page.$('fr-join-group').disabled, false);
  assert.equal(page.$('fr-host-go').disabled, false);
  await page.press('fr-join-group');
  await page.press('fr-join-group');
  assert.equal(page.asks.fetch.length, 3);
  page.asks.fetch[2].reply(true, { configured: true });
  await tick();
  page.asks.fetch[3].reply(true, grant);
  await tick();
  assert.equal(page.frames.length, 1);
});
