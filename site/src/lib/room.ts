// Logic for the Fractal room on /join (ORD-2428): stages, speaker order, ranking,
// the host's shared state, and the video settings. Pure functions, no DOM, so
// node --test can run them. Timers reuse createTimer from ./join.

import { INTRO_MS, PRESENTER_MS, createTimer, type Timer } from './join.ts';

export const MAX_PEOPLE = 6;
export const STAGES = ['Intros', 'Presentations', 'Ranking'] as const;
export type Stage = 0 | 1 | 2;

/** Whoever helped The ZAO most goes first; names are whatever people typed or Jitsi shows. */
export interface RoomState {
  v: 1;
  stage: Stage;
  who: number;
  names: string[];
  /** who each name is (participant id), so two people with one name stay two people; not sent to guests */
  ids?: string[];
  rank: number[];
  /** ms left on the clock when it was last paused or reset */
  left: number;
  /** wall-clock ms when the running clock reaches zero; null when paused */
  endsAt: number | null;
  /** increases on every host change, so an older message never overwrites a newer one */
  seq: number;
}

export function stageMs(stage: Stage): number {
  return stage === 0 ? INTRO_MS : PRESENTER_MS;
}

export function cleanNames(list: string[]): string[] {
  const out: string[] = [];
  for (const n of list) {
    const s = String(n ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40).trimEnd();
    if (s && out.length < MAX_PEOPLE) out.push(s);
  }
  return out;
}

export function initialState(names: string[]): RoomState {
  const n = cleanNames(names);
  return { v: 1, stage: 0, who: 0, names: n, rank: n.map((_, i) => i), left: INTRO_MS, endsAt: null, seq: 0 };
}

export function remaining(s: RoomState, now: number): number {
  return s.endsAt === null ? s.left : Math.max(0, s.endsAt - now);
}

const bump = (s: RoomState, patch: Partial<RoomState>): RoomState => ({ ...s, ...patch, seq: s.seq + 1 });

export function goTo(s: RoomState, stage: Stage, who: number): RoomState {
  const w = Math.max(0, Math.min(who, Math.max(0, s.names.length - 1)));
  return bump(s, { stage, who: w, left: stage < 2 ? stageMs(stage) : 0, endsAt: null });
}

/** Start or pause the clock. Uses createTimer so the rules match the old page. */
export function toggle(s: RoomState, now: number): RoomState {
  if (s.stage === 2) return s;
  const t = timerFor(s, now);
  if (t.isRunning()) {
    t.pause(now);
    return bump(s, { left: t.remaining(now), endsAt: null });
  }
  if (t.isDone(now)) return s;
  t.start(now);
  return bump(s, { left: t.remaining(now), endsAt: now + t.remaining(now) });
}

export function reset(s: RoomState): RoomState {
  return s.stage === 2 ? s : bump(s, { left: stageMs(s.stage), endsAt: null });
}

/** Next speaker; after the last one, the next stage. */
export function next(s: RoomState): RoomState {
  if (s.stage === 2) return s;
  const last = s.who >= s.names.length - 1;
  return last ? goTo(s, (s.stage + 1) as Stage, 0) : goTo(s, s.stage, s.who + 1);
}

export function nextLabel(s: RoomState): string {
  const last = s.who >= s.names.length - 1;
  if (!last) return 'Next speaker';
  return s.stage === 0 ? 'Start presentations' : 'Go to ranking';
}

export function moveRank(s: RoomState, i: number, d: -1 | 1): RoomState {
  const j = i + d;
  if (i < 0 || j < 0 || i >= s.rank.length || j >= s.rank.length) return s;
  const r = s.rank.slice();
  [r[i], r[j]] = [r[j], r[i]];
  return bump(s, { rank: r });
}

/** Keys for names typed by hand: the second "Guest" is a different person from the first. */
function nameKeys(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const k = seen.get(n) ?? 0;
    seen.set(n, k + 1);
    return `${n}\n${k}`;
  });
}

/**
 * Rebuild the people list when someone joins or leaves, keeping the order of those still here.
 * People from the call carry their participant id; names typed by hand are plain strings.
 */
export function setNames(s: RoomState, people: (string | { id: string; name: string })[]): RoomState {
  const n: string[] = [];
  const given: string[] = [];
  for (const p of people) {
    const [name] = cleanNames([typeof p === 'string' ? p : p.name]);
    if (!name || n.length >= MAX_PEOPLE) continue;
    n.push(name);
    if (typeof p !== 'string') given.push(p.id);
  }
  const typed = given.length !== n.length;
  // One line edited by hand is the same person renamed: nothing moves.
  if (typed && n.length === s.names.length && n.filter((x, i) => x !== s.names[i]).length <= 1) {
    return bump(s, { names: n, ids: nameKeys(n) });
  }
  const ids = typed ? nameKeys(n) : given;
  const old = !typed && s.ids ? s.ids : nameKeys(s.names);
  const kept = s.rank.map((i) => old[i]).filter((x) => ids.includes(x));
  const order = [...kept, ...ids.filter((x) => !kept.includes(x))];
  // If the speaker left, keep their place in the order rather than going back to the first person.
  const at = ids.indexOf(old[s.who]);
  const who = at >= 0 ? at : Math.max(0, Math.min(s.who, ids.length - 1));
  return bump(s, { names: n, ids, rank: order.map((x) => ids.indexOf(x)), who });
}

function timerFor(s: RoomState, now: number): Timer {
  const total = stageMs(s.stage);
  const t = createTimer(total);
  const left = remaining(s, now);
  // replay the used time: start, then pause after it
  if (left < total) {
    t.start(0);
    t.pause(total - left);
  }
  if (s.endsAt !== null && left > 0) t.start(now);
  return t;
}

// ---- Shared state: the host sends it over the video service's message channel. ----

export const MSG_PREFIX = 'zao-fractal-room:';

export function encodeState(s: RoomState): string {
  const { ids: _ids, ...shared } = s;
  return MSG_PREFIX + JSON.stringify(shared);
}

/** Read a message. Returns null for anything that is not a well-formed room state. */
export function decodeState(text: unknown): RoomState | null {
  if (typeof text !== 'string' || !text.startsWith(MSG_PREFIX) || text.length > 4000) return null;
  let o: any;
  try {
    o = JSON.parse(text.slice(MSG_PREFIX.length));
  } catch {
    return null;
  }
  if (!o || o.v !== 1 || ![0, 1, 2].includes(o.stage) || !Array.isArray(o.names) || !Array.isArray(o.rank)) return null;
  const names = cleanNames(o.names);
  // every name must already be clean: a message that needs cleaning did not come from our page
  if (names.length !== o.names.length || names.some((x, i) => x !== o.names[i])) return null;
  const n = names.length;
  if (o.rank.length !== n || [...o.rank].sort((a: number, b: number) => a - b).some((x: number, i: number) => x !== i)) return null;
  if (!Number.isInteger(o.who) || o.who < 0 || (n && o.who >= n)) return null;
  if (typeof o.left !== 'number' || o.left < 0 || o.left > PRESENTER_MS) return null;
  if (o.endsAt !== null && typeof o.endsAt !== 'number') return null;
  if (!Number.isInteger(o.seq) || o.seq < 0) return null;
  return { v: 1, stage: o.stage, who: o.who, names, rank: o.rank.slice(), left: o.left, endsAt: o.endsAt, seq: o.seq };
}

/**
 * A guest applies a message only when it comes from the host's participant id
 * and is newer than what it shows. Anyone else's message is ignored.
 */
export function acceptFromHost(current: RoomState, incoming: RoomState | null, senderId: string, hostId: string | null): RoomState {
  if (!incoming || !hostId || senderId !== hostId) return current;
  return incoming.seq > current.seq ? incoming : current;
}

// ---- Video settings (Jitsi as a Service on 8x8.vc) ----

export const JAAS_DOMAIN = '8x8.vc';

export function jaasScriptUrl(appId: string): string {
  return `https://${JAAS_DOMAIN}/${encodeURIComponent(appId)}/external_api.js`;
}

/** Options for new JitsiMeetExternalAPI(JAAS_DOMAIN, options). Our own buttons drive the call. */
export function jaasOptions(appId: string, room: string, jwt: string, name: string, parentNode: unknown) {
  return {
    roomName: `${appId}/${room}`,
    jwt,
    parentNode,
    width: '100%',
    height: '100%',
    userInfo: { displayName: name },
    configOverwrite: {
      prejoinConfig: { enabled: false },
      disableDeepLinking: true,
      toolbarButtons: [],
      fileRecordingsEnabled: false,
      liveStreamingEnabled: false,
      transcription: { enabled: false },
    },
    interfaceConfigOverwrite: { SHOW_JITSI_WATERMARK: false, MOBILE_APP_PROMO: false },
  };
}

/** The four call buttons and the Jitsi command each sends. */
export const CONTROLS = [
  { key: 'mic', on: 'Mute', off: 'Unmute', cmd: 'toggleAudio' },
  { key: 'cam', on: 'Stop video', off: 'Start video', cmd: 'toggleVideo' },
  { key: 'share', on: 'Stop sharing', off: 'Share screen', cmd: 'toggleShareScreen' },
  { key: 'hand', on: 'Lower hand', off: 'Raise hand', cmd: 'toggleRaiseHand' },
] as const;

// ---- Host sign-in ----

/** The text a host's wallet signs. Same as buildHostMessage in api/_lib/room-core.js. Keep in step. */
export function buildHostMessage(host: string, room: string, address: string, nonce: string, issuedAt: string): string {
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

// ---- Room links ----

/** The link a host shares: /join with the room and the signed invite in the fragment (never sent to a server log). */
export function inviteLink(origin: string, room: string, invite: string): string {
  return `${origin}/join#room=${encodeURIComponent(room)}&invite=${encodeURIComponent(invite)}`;
}

/**
 * The link Copy room link gives. In fallback the video on this page is gone and the host
 * uses the public new-tab room, so the copied link must point there too, or the
 * group splits across two calls.
 */
export function shareTarget(fallback: boolean, invite: string, fallbackUrl: string): string {
  return fallback ? fallbackUrl : invite;
}

export function readInvite(hash: string): { room: string; invite: string } | null {
  const p = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const room = p.get('room') || '';
  const invite = p.get('invite') || '';
  if (!/^zao-fractal-g([1-9]|[1-9][0-9])-[abcdefghjkmnpqrstuvwxyz23456789]{12}$/.test(room)) return null;
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(invite) || invite.length > 4000) return null;
  return { room, invite };
}
