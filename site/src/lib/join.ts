// Logic for the unlisted /join page: hard-to-guess Jitsi room names and the
// two speaking timers. Pure functions, no DOM, so node --test can run them.
// No room name or password is ever stored here; names are made per session.

export const INTRO_MS = 60_000;
export const PRESENTER_MS = 240_000;
export const WARN_MS = 30_000;

// No 0/O/1/l/i, so a name read aloud or typed from a phone survives.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const SUFFIX_LEN = 12;

export function randomSuffix(bytes: (n: number) => Uint8Array, len = SUFFIX_LEN): string {
  let out = '';
  // Rejection sampling: no modulo bias. 248 is the largest multiple of 31 below 256.
  while (out.length < len) {
    for (const b of bytes(len * 2)) {
      if (b < 248 && out.length < len) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

export function roomName(group: number, suffix: string): string {
  return `zao-fractal-g${group}-${suffix}`;
}

export function roomUrl(name: string): string {
  return `https://meet.jit.si/${encodeURIComponent(name)}`;
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface Timer {
  start(now: number): void;
  pause(now: number): void;
  reset(): void;
  remaining(now: number): number;
  isRunning(): boolean;
  isDone(now: number): boolean;
  isWarning(now: number): boolean;
}

export function createTimer(durationMs: number): Timer {
  let elapsedBefore = 0;
  let startedAt: number | null = null;
  const elapsed = (now: number) => elapsedBefore + (startedAt === null ? 0 : Math.max(0, now - startedAt));
  const remaining = (now: number) => Math.max(0, durationMs - elapsed(now));
  return {
    start(now) {
      if (startedAt === null && remaining(now) > 0) startedAt = now;
    },
    pause(now) {
      if (startedAt !== null) {
        elapsedBefore = elapsed(now);
        startedAt = null;
      }
    },
    reset() {
      elapsedBefore = 0;
      startedAt = null;
    },
    remaining,
    isRunning: () => startedAt !== null,
    isDone: (now) => remaining(now) === 0,
    isWarning: (now) => remaining(now) > 0 && remaining(now) <= WARN_MS,
  };
}
