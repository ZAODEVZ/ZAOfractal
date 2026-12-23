// Core of POST /api/room-token, kept apart from the Vercel handler so it can be
// tested without a network (see api/_room.test.mjs). ORD-2428.
//
// What it does: signs a short-lived token for one Jitsi room on 8x8's hosted
// service (JaaS). The private key lives only in Vercel settings and is read from
// the environment at call time. It is never returned, logged or sent to the page.
//
// - A host gets moderator rights only after the visitor's own wallet signs a
//   hosting message that names this site and this room, and holds Respect (the
//   signature and balance checks are api/_lib/member-core.js). Each message
//   works once. A typed name is never enough.
// - The host also gets an invite: a second signed token, bound to the same room
//   and expiry. A guest gets a room token only with a valid invite, and never
//   moderator rights.
// - Tokens cover one room and expire soon after the session.
// - Recording, live streaming, transcription and dial-out are off in every token.
//
// No new dependency: RS256 signing uses node:crypto.

import crypto from 'node:crypto';
import { isAddress, getAddress } from 'viem';
import { makeClient, verifySignature, readMembership, MemberError, MAX_SKEW_MS } from './member-core.js';

export { MemberError };

/** How long a room token and its invite live. A Fractal session is about 90 minutes. */
export const SESSION_MS = 2 * 60 * 60 * 1000;
/** Clock drift allowed on not-before. */
export const SKEW_S = 60;
const INVITE_AUD = 'zao-fractal-invite';
const INVITE_ISS = 'zao-fractal';
const MAX_NAME = 40;

/** How old a signed hosting message may be. */
export const HOST_MAX_AGE_MS = 5 * 60 * 1000;

/** Room names the page makes: zao-fractal-g<1-99>-<12 from the join alphabet>. Same as site/src/lib/join.ts. */
export const ROOM_RE = /^zao-fractal-g([1-9]|[1-9][0-9])-[abcdefghjkmnpqrstuvwxyz23456789]{12}$/;

/** The three settings Zaal pastes into Vercel. Names are exact. */
export const ENV_NAMES = ['JAAS_APP_ID', 'JAAS_KEY_ID', 'JAAS_PRIVATE_KEY'];

/** Read the settings. Returns null when any is missing, so the page uses the fallback. */
export function readConfig(env = process.env) {
  const appId = (env.JAAS_APP_ID || '').trim();
  const keyId = (env.JAAS_KEY_ID || '').trim();
  // Vercel keeps a pasted multi-line PEM as is; a one-line paste with \n escapes is accepted too.
  const pem = (env.JAAS_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (!appId || !keyId || !pem) return null;
  if (!/^vpaas-magic-cookie-[0-9a-f]{32}$/.test(appId)) return null;
  if (!keyId.startsWith(appId + '/')) return null;
  let privateKey;
  try {
    privateKey = crypto.createPrivateKey(pem);
  } catch {
    return null;
  }
  return { appId, keyId, privateKey, publicKey: crypto.createPublicKey(privateKey) };
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

export function signJwt(header, payload, privateKey) {
  const head = b64url(JSON.stringify({ ...header, alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey);
  return `${head}.${body}.${b64url(sig)}`;
}

/** Verify an RS256 token we signed. Returns its payload, or null for anything wrong. */
export function verifyJwt(token, publicKey, { aud, nowS }) {
  if (typeof token !== 'string' || token.length > 4000) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!header || header.alg !== 'RS256') return null;
  let good = false;
  try {
    good = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), publicKey, Buffer.from(parts[2], 'base64url'));
  } catch {
    return null;
  }
  if (!good || !payload || typeof payload !== 'object') return null;
  if (payload.aud !== aud) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowS) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > nowS + SKEW_S) return null;
  return payload;
}

/** A display name for Jitsi: trimmed, no control characters, at most 40 characters. */
export function cleanName(name, fallback) {
  const s = String(name ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, MAX_NAME);
  return s || fallback;
}

/**
 * The exact text a host's wallet signs. site/src/lib/room.ts builds the same
 * text; keep the two in step. It is not the member view text, so a member view
 * signature cannot host, and it names the room it is for.
 */
export function buildHostMessage({ host, room, address, nonce, issuedAt }) {
  return [
    `${host} asks you to sign in as the host of a ZAO Fractal video room.`,
    '',
    'This reads your ZAO Respect balance and works once, for the room below. It is free and sends no transaction.',
    '',
    `Room: ${room}`,
    `Address: ${address}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
  ].join('\n');
}

/** Read the fields back. Null unless the text is exactly what buildHostMessage makes. */
function parseHostMessage(message) {
  if (typeof message !== 'string' || message.length > 1000) return null;
  const m = message.match(/\nRoom: (\S+)\nAddress: (0x[0-9a-fA-F]{40})\nNonce: ([0-9a-f]{16,64})\nIssued At: (\S+)$/);
  if (!m) return null;
  const f = { host: message.split(' ')[0], room: m[1], address: m[2], nonce: m[3], issuedAt: m[4] };
  return buildHostMessage(f) === message ? f : null;
}

/** Check the hosting message against this request, without the network. */
function validateHostRequest(body, { room, host, now }) {
  const { address, message, signature } = body;
  if (typeof address !== 'string' || !isAddress(address, { strict: false })) {
    throw new MemberError(400, 'Missing or invalid address.');
  }
  if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]+$/.test(signature) || signature.length > 20000) {
    throw new MemberError(400, 'Missing or invalid signature.');
  }
  const f = parseHostMessage(message);
  if (!f) throw new MemberError(400, 'Message is not a hosting message.');
  if (f.address.toLowerCase() !== address.toLowerCase()) throw new MemberError(400, 'Message address does not match.');
  if (!host || f.host.toLowerCase() !== String(host).toLowerCase()) {
    throw new MemberError(400, 'Message was made for a different site.');
  }
  if (f.room !== room) throw new MemberError(400, 'Message was made for a different room.');
  const issued = Date.parse(f.issuedAt);
  if (Number.isNaN(issued)) throw new MemberError(400, 'Message time is not valid.');
  if (now - issued > HOST_MAX_AGE_MS || issued - now > MAX_SKEW_MS) {
    throw new MemberError(400, 'Message has expired. Please try again.');
  }
  return { proof: { address: getAddress(address), message, signature }, until: issued + HOST_MAX_AGE_MS };
}

// Hosting messages already used, until they expire. This memory belongs to one
// server instance: another instance does not see it. The room in the message and
// its short life limit what a second use elsewhere could reach.
const usedHostMessages = new Map();

/** Signature, then Respect. Resolves to { member: boolean }. */
export async function checkHostMember(proof, { client = makeClient() } = {}) {
  if (!(await verifySignature(client, proof))) throw new MemberError(401, 'Signature does not match this wallet.');
  return { member: await readMembership(client, proof.address) };
}

/** The JaaS room token. Moderator only when the caller has proved it is a host. */
export function roomToken(cfg, { room, name, moderator, nowS, expS, id }) {
  return signJwt(
    { kid: cfg.keyId },
    {
      aud: 'jitsi',
      iss: 'chat',
      sub: cfg.appId,
      room,
      nbf: nowS - SKEW_S,
      exp: expS,
      context: {
        user: { id, name, moderator: moderator ? 'true' : 'false' },
        features: { recording: 'false', livestreaming: 'false', transcription: 'false', 'outbound-call': 'false', 'sip-outbound-call': 'false' },
      },
    },
    cfg.privateKey,
  );
}

export function inviteToken(cfg, { room, nowS, expS }) {
  return signJwt({}, { aud: INVITE_AUD, iss: INVITE_ISS, room, nbf: nowS - SKEW_S, exp: expS }, cfg.privateKey);
}

/** A small per-instance limit, so strangers cannot burn the free user allowance quickly. */
export function createLimiter({ max = 12, windowMs = 10 * 60 * 1000 } = {}) {
  const hits = new Map();
  return (key, now) => {
    const k = String(key || 'unknown');
    const list = (hits.get(k) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) {
      hits.set(k, list);
      return false;
    }
    list.push(now);
    hits.set(k, list);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return true;
  };
}

/**
 * One request. body.mode is 'status', 'host' or 'guest'.
 * Resolves to the JSON to send; throws MemberError with a status for refusals.
 * `member` checks the signature and Respect, injectable for tests.
 */
export async function handleRoomRequest(body, { env = process.env, host, now = Date.now(), member = checkHostMember } = {}) {
  const cfg = readConfig(env);
  if (!body || typeof body !== 'object') throw new MemberError(400, 'Expected a JSON body.');
  if (body.mode === 'status') return { configured: !!cfg };
  if (!cfg) throw new MemberError(503, 'Video is not set up yet. Use the new-tab room or Discord.');
  const room = typeof body.room === 'string' ? body.room : '';
  if (!ROOM_RE.test(room)) throw new MemberError(400, 'Room name is not valid.');
  const nowS = Math.floor(now / 1000);

  if (body.mode === 'host') {
    // This check signs nothing and holds no key: the wallet proves itself, Respect proves membership.
    const { proof, until } = validateHostRequest(body, { room, host, now });
    for (const [text, end] of usedHostMessages) if (end < now) usedHostMessages.delete(text);
    if (usedHostMessages.has(proof.message)) throw new MemberError(403, 'This signature was already used. Please sign again.');
    usedHostMessages.set(proof.message, until); // taken before the await, so two requests at once cannot both pass
    let isMember = false;
    try {
      ({ member: isMember } = await member(proof));
    } finally {
      if (!isMember) usedHostMessages.delete(proof.message); // nothing was issued
    }
    if (!isMember) throw new MemberError(403, 'Only a ZAO member can host. Join a host\u2019s room with their link instead.');
    const expS = nowS + Math.floor(SESSION_MS / 1000);
    const name = cleanName(body.name, 'Host');
    return {
      configured: true,
      appId: cfg.appId,
      room,
      moderator: true,
      expires: expS * 1000,
      jwt: roomToken(cfg, { room, name, moderator: true, nowS, expS, id: 'host-' + crypto.randomUUID() }), // random: the wallet address never goes to the video provider
      invite: inviteToken(cfg, { room, nowS, expS }),
    };
  }

  if (body.mode === 'guest') {
    const inv = verifyJwt(body.invite, cfg.publicKey, { aud: INVITE_AUD, nowS });
    if (!inv || inv.iss !== INVITE_ISS) throw new MemberError(403, 'This room link is not valid or has expired. Ask your host for a new one.');
    if (inv.room !== room) throw new MemberError(403, 'This room link is for a different room.');
    const name = cleanName(body.name, 'Guest');
    return {
      configured: true,
      appId: cfg.appId,
      room,
      moderator: false,
      expires: inv.exp * 1000,
      // never moderator, whatever the body says; never longer than the invite
      jwt: roomToken(cfg, { room, name, moderator: false, nowS, expS: inv.exp, id: 'guest-' + crypto.randomUUID() }),
    };
  }
  throw new MemberError(400, 'Unknown request.');
}
