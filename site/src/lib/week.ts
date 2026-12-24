// Fractal week number, anchored to a known meeting.
//
// Anchor: Fractal 122 is Monday 2 November 2026, 6pm ET (23:00 UTC).
// Meetings run weekly on Mondays, so every 7 days before or after the anchor
// is one fractal lower or higher.
//
// The number shown is the current or upcoming meeting. It rolls over to the
// next number one day after a meeting starts (Tuesday 23:00 UTC), so on a
// Monday the page shows that evening's meeting. The one-day grace also absorbs
// the 1-hour shift when US daylight saving moves 6pm ET to 22:00 UTC.
//
// The number is always shown with the Monday it belongs to (fractalDateLabel).
// A static page is only rebuilt on deploy, so a reader with no JavaScript, a
// crawler or a fetch sees the build-time number: on 7 Dec 2026 the raw HTML
// said "This week is meeting number 126" a week after meeting 126. With the
// date beside it, a stale page reads "Meeting number 126 is on Monday,
// November 30", which is still true.
//
// The homepage is static, so this runs at build time; index.astro also bundles
// it into a small client script (an external file, so the strict CSP allows it)
// so the number stays right between deploys.

export const FRACTAL_ANCHOR_NUMBER = 122;
export const FRACTAL_ANCHOR_MS = Date.UTC(2026, 10, 2, 23, 0, 0); // 2 Nov 2026 23:00 UTC
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const ROLLOVER_MS = 24 * 60 * 60 * 1000;

export function fractalNumberAt(nowMs: number): number {
  const weeks = Math.ceil((nowMs - FRACTAL_ANCHOR_MS - ROLLOVER_MS) / WEEK_MS);
  return Math.max(1, FRACTAL_ANCHOR_NUMBER + weeks);
}

export function currentFractalWeek(): number {
  return fractalNumberAt(Date.now());
}

/** The 6pm ET start of the given meeting, in ms. */
export function fractalStartMs(number: number): number {
  return FRACTAL_ANCHOR_MS + (number - FRACTAL_ANCHOR_NUMBER) * WEEK_MS;
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  timeZone: 'America/New_York',
});

/** The day of the given meeting, in Eastern time, e.g. "Monday, December 7". */
export function fractalDateLabel(number: number): string {
  return DATE_FORMAT.format(new Date(fractalStartMs(number)));
}
