// Run from the repo root: npm test. The leading "_" keeps Vercel from deploying
// this file as a function. No network: the member check is replaced, and the
// JaaS key is a throwaway made fresh for each run. ORD-2428.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  handleRoomRequest,
  readConfig,
  verifyJwt,
  signJwt,
  createLimiter,
  cleanName,
  ENV_NAMES,
  SESSION_MS,
  HOST_MAX_AGE_MS,
  buildHostMessage,
  checkHostMember,
  MemberError,
} from './_lib/room-core.js';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { buildMemberMessage } from './_lib/member-core.js';
import handler from './room-token.js';

const NOW = Date.parse('2026-12-21T23:00:00.000Z');
const ROOM = 'zao-fractal-g2-abcdefghjkmn';
const OTHER = 'zao-fractal-g3-pqrstuvwxyz2';
const APP = 'vpaas-magic-cookie-' + '0123456789abcdef'.repeat(2);
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const ENV = { JAAS_APP_ID: APP, JAAS_KEY_ID: APP + '/abc123', JAAS_PRIVATE_KEY: PEM };
const cfg = readConfig(ENV);
const member = (yes) => async () => ({ member: yes });
const decode = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
const head = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[0], 'base64url').toString('utf8'));
const refuse = (p, status) => assert.rejects(p, (e) => e instanceof MemberError && e.status === status);

const HOST = 'fractal.example';
const wallet = privateKeyToAccount(generatePrivateKey());
let nonces = 0;
/** A host request body with a fresh hosting message. `sig` is only checked by the real check. */
function hostBody({ room = ROOM, at = NOW, host = HOST, sig = '0x00' } = {}) {
  const nonce = (++nonces).toString(16).padStart(32, '0');
  const message = buildHostMessage({ host, room, address: wallet.address, nonce, issuedAt: new Date(at).toISOString() });
  return { mode: 'host', room, name: 'Host', address: wallet.address, message, signature: sig };
}
const opts = (over = {}) => ({ env: ENV, host: HOST, now: NOW, member: member(true), ...over });

async function hostGrant({ room = ROOM } = {}) {
  return handleRoomRequest(hostBody({ room }), opts());
}

test('settings: all three are needed, and the names are exact', () => {
  assert.deepEqual(ENV_NAMES, ['JAAS_APP_ID', 'JAAS_KEY_ID', 'JAAS_PRIVATE_KEY']);
  assert.ok(cfg);
  for (const k of ENV_NAMES) assert.equal(readConfig({ ...ENV, [k]: '' }), null, `${k} missing: not configured`);
  assert.equal(readConfig({ ...ENV, JAAS_PRIVATE_KEY: 'not a key' }), null);
  assert.equal(readConfig({ ...ENV, JAAS_KEY_ID: 'someone-else/abc' }), null, 'key id must belong to the app');
  assert.ok(readConfig({ ...ENV, JAAS_PRIVATE_KEY: PEM.replace(/\n/g, '\\n') }), 'a one-line paste with \\n is accepted');
});

test('fallback: with no settings, status says not configured and tokens are refused with 503', async () => {
  assert.deepEqual(await handleRoomRequest({ mode: 'status' }, { env: {} }), { configured: false });
  assert.deepEqual(await handleRoomRequest({ mode: 'status' }, { env: ENV }), { configured: true });
  await refuse(handleRoomRequest({ mode: 'host', room: ROOM }, { env: {}, now: NOW, member: member(true) }), 503);
});

test('a verified member host gets a moderator token for exactly this room, with every extra feature off', async () => {
  const r = await hostGrant();
  const t = decode(r.jwt);
  assert.equal(head(r.jwt).kid, ENV.JAAS_KEY_ID);
  assert.equal(head(r.jwt).alg, 'RS256');
  assert.equal(t.aud, 'jitsi');
  assert.equal(t.iss, 'chat');
  assert.equal(t.sub, APP);
  assert.equal(t.room, ROOM);
  assert.equal(t.context.user.moderator, 'true');
  assert.deepEqual(t.context.features, { recording: 'false', livestreaming: 'false', transcription: 'false', 'outbound-call': 'false', 'sip-outbound-call': 'false' });
  assert.equal(t.exp, Math.floor(NOW / 1000) + SESSION_MS / 1000, 'expires two hours after it was made');
  assert.ok(verifyJwt(r.jwt, cfg.publicKey, { aud: 'jitsi', nowS: Math.floor(NOW / 1000) }));
});

test('a typed name is never enough: a non-member, or a failed wallet check, gets no host token', async () => {
  await refuse(handleRoomRequest({ ...hostBody(), name: 'Zaal' }, opts({ member: member(false) })), 403);
  const fails = async () => {
    throw new MemberError(401, 'Signature does not match this wallet.');
  };
  await refuse(handleRoomRequest(hostBody(), opts({ member: fails })), 401);
});

test('the default host check is the real member check: an unsigned body is refused before any token', async () => {
  await refuse(handleRoomRequest({ mode: 'host', room: ROOM, name: 'Host' }, { env: ENV, host: 'fractal.thezao.com', now: NOW }), 400);
});

/** The real check, with only the chain replaced: signatures are verified for real. */
const chain = { readContract: async () => 1n, verifyMessage: async () => false };
const real = opts({ member: (proof) => checkHostMember(proof, { client: chain }) });
async function signed(over) {
  const body = hostBody(over);
  body.signature = await wallet.signMessage({ message: body.message });
  return body;
}

test('a signed hosting message works once: a second use is refused, also at the same moment', async () => {
  const body = await signed();
  assert.equal((await handleRoomRequest(body, real)).moderator, true);
  await refuse(handleRoomRequest(body, real), 403);
  await refuse(handleRoomRequest(body, { ...real, now: NOW + HOST_MAX_AGE_MS }), 403);
  const twice = await signed();
  const both = await Promise.allSettled([handleRoomRequest(twice, real), handleRoomRequest(twice, real)]);
  assert.deepEqual(both.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
});

test('a hosting message is for one room, one site and a few minutes', async () => {
  const body = await signed();
  await refuse(handleRoomRequest({ ...body, room: OTHER }, real), 400);
  // rewriting the room in the text breaks the signature
  await refuse(handleRoomRequest({ ...body, room: OTHER, message: body.message.replace(ROOM, OTHER) }, real), 401);
  await refuse(handleRoomRequest(body, { ...real, host: 'other.example' }), 400);
  await refuse(handleRoomRequest(body, { ...real, now: NOW + HOST_MAX_AGE_MS + 1 }), 400);
  assert.equal((await handleRoomRequest(body, real)).moderator, true, 'refusals did not use it up');
});

test('a member view signature cannot host', async () => {
  const message = buildMemberMessage({ host: HOST, address: wallet.address, nonce: '0123456789abcdef', issuedAt: new Date(NOW).toISOString() });
  const signature = await wallet.signMessage({ message });
  await refuse(handleRoomRequest({ mode: 'host', room: ROOM, address: wallet.address, message, signature }, real), 400);
});

test('the hosting text is the one the page signs (same literal in site/tests/room.test.mjs)', () => {
  assert.equal(
    buildHostMessage({ host: 'h.example', room: ROOM, address: '0xA', nonce: 'n', issuedAt: 't' }),
    'h.example asks you to sign in as the host of a ZAO Fractal video room.\n\nThis reads your ZAO Respect balance and works once, for the room below. It is free and sends no transaction.\n\nRoom: zao-fractal-g2-abcdefghjkmn\nAddress: 0xA\nNonce: n\nIssued At: t',
  );
});

test('the wallet address never goes into the video token', async () => {
  const [a, b] = [decode((await hostGrant()).jwt), decode((await hostGrant()).jwt)];
  assert.match(a.context.user.id, /^host-[0-9a-f-]{36}$/);
  assert.notEqual(a.context.user.id, b.context.user.id);
  assert.ok(!JSON.stringify(a).toLowerCase().includes(wallet.address.slice(2).toLowerCase()));
});

test('a guest cannot become moderator, whatever the body asks for', async () => {
  const { invite } = await hostGrant();
  for (const extra of [{}, { moderator: true }, { moderator: 'true' }, { context: { user: { moderator: 'true' } } }, { mode: 'guest', name: 'Host' }]) {
    const r = await handleRoomRequest({ mode: 'guest', room: ROOM, name: 'Guest', invite, ...extra }, { env: ENV, now: NOW + 60_000 });
    assert.equal(r.moderator, false);
    assert.equal(decode(r.jwt).context.user.moderator, 'false');
    assert.equal(r.invite, undefined, 'a guest gets no invite to pass on as a host');
  }
});

test('a guest needs a valid invite: none, made up, or signed with another key are refused', async () => {
  await refuse(handleRoomRequest({ mode: 'guest', room: ROOM, name: 'G' }, { env: ENV, now: NOW }), 403);
  await refuse(handleRoomRequest({ mode: 'guest', room: ROOM, invite: 'a.b.c' }, { env: ENV, now: NOW }), 403);
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const forged = signJwt({}, { aud: 'zao-fractal-invite', iss: 'zao-fractal', room: ROOM, exp: Math.floor(NOW / 1000) + 3600 }, other);
  await refuse(handleRoomRequest({ mode: 'guest', room: ROOM, invite: forged }, { env: ENV, now: NOW }), 403);
  // a room token is not an invite: wrong audience
  const { jwt } = await hostGrant();
  await refuse(handleRoomRequest({ mode: 'guest', room: ROOM, invite: jwt }, { env: ENV, now: NOW }), 403);
});

test('an invite for one room fails on another', async () => {
  const { invite } = await hostGrant();
  await refuse(handleRoomRequest({ mode: 'guest', room: OTHER, invite }, { env: ENV, now: NOW }), 403);
});

test('an expired invite or token is refused; a guest token never outlives its invite', async () => {
  const { invite, jwt } = await hostGrant();
  const later = NOW + SESSION_MS + 1000;
  await refuse(handleRoomRequest({ mode: 'guest', room: ROOM, invite }, { env: ENV, now: later }), 403);
  assert.equal(verifyJwt(jwt, cfg.publicKey, { aud: 'jitsi', nowS: Math.floor(later / 1000) }), null, 'expired room token refused');
  const g = await handleRoomRequest({ mode: 'guest', room: ROOM, invite }, { env: ENV, now: NOW + 3_600_000 });
  assert.equal(decode(g.jwt).exp, decode(invite).exp);
});

test('a token changed after signing is refused', async () => {
  const { invite } = await hostGrant();
  const [h, , s] = invite.split('.');
  const body = Buffer.from(JSON.stringify({ ...decode(invite), room: OTHER })).toString('base64url');
  await refuse(handleRoomRequest({ mode: 'guest', room: OTHER, invite: `${h}.${body}.${s}` }, { env: ENV, now: NOW }), 403);
});

test('room names must be the ones the page makes', async () => {
  for (const room of ['', 'zao-fractal-g2-short', 'zao-fractal-g0-abcdefghjkmn', 'zao-fractal-g2-abcdefghjkm1', '*', 'zao-fractal-g2-abcdefghjkmn/../x']) {
    await refuse(hostGrant({ room }), 400);
  }
});

test('no secret reaches the page: responses carry no key, and errors never echo it', async () => {
  const keyBody = PEM.split('\n').filter((l) => l && !l.startsWith('-----')).join('');
  const chunks = [keyBody.slice(0, 40), keyBody.slice(100, 140)];
  const outputs = [
    await handleRoomRequest({ mode: 'status' }, { env: ENV }),
    await hostGrant(),
  ];
  const { invite } = outputs[1];
  outputs.push(await handleRoomRequest({ mode: 'guest', room: ROOM, invite }, { env: ENV, now: NOW }));
  for (const o of outputs) {
    const s = JSON.stringify(o);
    assert.doesNotMatch(s, /PRIVATE KEY/);
    for (const c of chunks) assert.ok(!s.includes(c), 'no part of the private key');
    assert.ok(!('privateKey' in o) && !('keyId' in o));
  }
  // through the HTTP handler, with a broken setting: the error is generic
  const saved = { ...process.env };
  Object.assign(process.env, ENV);
  try {
    const res = fakeRes();
    await handler({ method: 'POST', headers: { host: 'x' }, body: { mode: 'guest', room: ROOM, invite: 'bad' } }, res);
    assert.equal(res.code, 403);
    assert.ok(!JSON.stringify(res.json).includes(chunks[0]));
    assert.equal(res.headers['Cache-Control'], 'no-store');
  } finally {
    for (const k of ENV_NAMES) if (saved[k] === undefined) delete process.env[k];
  }
});

test('the private key is not in the repo or the built page source', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const files = ['api/room-token.js', 'api/_lib/room-core.js', 'site/src/pages/join.astro', 'site/src/lib/room.ts', 'vercel.json'];
  for (const f of files) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    assert.doesNotMatch(s, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, f);
    assert.doesNotMatch(s, /vpaas-magic-cookie-[0-9a-f]{32}/, `${f}: no real app id either`);
  }
});

test('basic limit: a burst from one address is cut off, others are not', () => {
  const allow = createLimiter({ max: 3, windowMs: 1000 });
  assert.equal([1, 2, 3, 4].map(() => allow('1.2.3.4', 0)).join(), 'true,true,true,false');
  assert.equal(allow('5.6.7.8', 0), true);
  assert.equal(allow('1.2.3.4', 1001), true, 'the window moves on');
});

test('names are cleaned and capped', () => {
  assert.equal(cleanName('  <b>Ann</b>\n', 'Guest'), 'bAnn/b');
  assert.equal(cleanName('', 'Guest'), 'Guest');
  assert.equal(cleanName('x'.repeat(80), 'G').length, 40);
});

test('the handler only takes POST and never caches', async () => {
  const res = fakeRes();
  await handler({ method: 'GET', headers: {} }, res);
  assert.equal(res.code, 405);
  assert.equal(res.headers['Cache-Control'], 'no-store');
});

function fakeRes() {
  const r = { headers: {}, code: 0, json: null };
  r.setHeader = (k, v) => (r.headers[k] = v);
  r.status = (c) => ((r.code = c), r);
  r.json = (j) => ((r.json = j), r);
  return r;
}
