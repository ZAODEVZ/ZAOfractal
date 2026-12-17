// The ZAO fractal calendar: our own weekly game, the DJ ZAO async round, and the
// Eden Creators events we play in (Zaal, 17 Dec 2026: "make a zao fractal calendar
// and include all these in it").
//
// One list drives both the /calendar page and /calendar.ics, so they cannot drift.
// Weekly events carry their first date and repeat every 7 days. Eden's Luma events
// are set in UTC (Luma lists them as Etc/GMT), so they are stored in UTC. Ours is
// 6pm New York time all year, so it is stored with that zone.

export type CalEvent = {
  id: string;
  title: string;
  who: string;
  where: string;
  link: string;
  note: string;
  /** Weekly repeat day, or null for a one-off. */
  weekly: 'MO' | 'TH' | null;
  /** First start, in UTC ms. */
  startMs: number;
  minutes: number;
  /** 'ny' = 6pm New York every week, through daylight saving. 'utc' = fixed UTC time. */
  zone: 'ny' | 'utc';
};

export const EVENTS: CalEvent[] = [
  {
    id: 'zao-fractal',
    title: 'ZAO Fractal',
    who: 'The ZAO',
    where: 'ZAO Discord',
    link: 'https://luma.com/zao',
    note: 'The weekly Respect game. Share what you did, rank together, earn Respect.',
    weekly: 'MO',
    startMs: Date.UTC(2026, 11, 21, 23, 0, 0), // Mon 21 Dec 2026, 6pm ET
    minutes: 90,
    zone: 'ny',
  },
  {
    id: 'eden-town-hall',
    title: 'Eden Town Hall',
    who: 'Eden Creators',
    where: 'Zoom',
    link: 'https://luma.com/4i3nj3qh',
    note: 'Open discussion before Eden Fractal.',
    weekly: 'TH',
    startMs: Date.UTC(2026, 11, 17, 14, 0, 0),
    minutes: 60,
    zone: 'utc',
  },
  {
    id: 'eden-fractal',
    title: 'Eden Fractal',
    who: 'Eden Creators',
    where: 'Zoom',
    link: 'https://luma.com/qqd2fakr',
    note: 'The Eden Respect game, right after the Town Hall.',
    weekly: 'TH',
    startMs: Date.UTC(2026, 11, 17, 15, 0, 0),
    minutes: 60,
    zone: 'utc',
  },
  {
    id: 'dj-zao-async-dec',
    title: 'DJ ZAO async round closes',
    who: 'The ZAO',
    where: 'GitHub',
    link: 'https://github.com/bettercallzaal/DJ-ZAO/issues/126',
    note: 'December round, one for the whole month. Post what you did before it closes.',
    weekly: null,
    startMs: Date.UTC(2027, 0, 1, 4, 59, 0), // Thu 31 Dec 2026, 11:59 PM ET
    minutes: 1,
    zone: 'utc',
  },
];

export const ALL_EDEN = 'https://luma.com/edencreators';
export const ALL_ZAO = 'https://luma.com/zao';

const pad = (n: number) => String(n).padStart(2, '0');

/** 20261217T150000Z */
export function icsUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
}

/** Text escaping for ICS values (RFC 5545 3.3.11). */
export function icsText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

// New York zone block, so a 6pm event stays 6pm through daylight saving.
const NY_TZ = [
  'BEGIN:VTIMEZONE',
  'TZID:America/New_York',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:-0500',
  'TZOFFSETTO:-0400',
  'TZNAME:EDT',
  'DTSTART:19700308T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:-0400',
  'TZOFFSETTO:-0500',
  'TZNAME:EST',
  'DTSTART:19701101T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

/** Local New York wall time for a UTC instant, as 20261221T180000. Works for any date. */
export function nyLocal(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}${get('month')}${get('day')}T${get('hour')}${get('minute')}00`;
}

/** Fold lines over 75 octets (RFC 5545 3.1). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ' ' + rest.slice(74); }
  out.push(rest);
  return out.join('\r\n');
}

export function toICS(events: CalEvent[] = EVENTS, stampMs = Date.UTC(2026, 11, 17)): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ZAO//fractal calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:ZAO fractal calendar',
    'X-WR-CALDESC:The ZAO Fractal\\, the DJ ZAO async round and the Eden Creators events',
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    ...NY_TZ,
  ];
  for (const e of events) {
    const endMs = e.startMs + e.minutes * 60_000;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${e.id}@fractal.thezao.com`);
    lines.push(`DTSTAMP:${icsUtc(stampMs)}`);
    if (e.zone === 'ny') {
      lines.push(`DTSTART;TZID=America/New_York:${nyLocal(e.startMs)}`);
      lines.push(`DTEND;TZID=America/New_York:${nyLocal(endMs)}`);
    } else {
      lines.push(`DTSTART:${icsUtc(e.startMs)}`);
      lines.push(`DTEND:${icsUtc(endMs)}`);
    }
    if (e.weekly) lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${e.weekly}`);
    lines.push(`SUMMARY:${icsText(e.title)}`);
    lines.push(`LOCATION:${icsText(e.where)}`);
    lines.push(`DESCRIPTION:${icsText(`${e.note} ${e.link}`)}`);
    lines.push(`URL:${e.link}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** The next start at or after nowMs, for a weekly event (6pm NY kept across daylight saving). */
export function nextStart(e: CalEvent, nowMs: number): number | null {
  const endOf = (s: number) => s + e.minutes * 60_000;
  if (!e.weekly) return endOf(e.startMs) >= nowMs ? e.startMs : null;
  const WEEK = 7 * 24 * 3600_000;
  let s = e.startMs;
  if (endOf(s) < nowMs) s += Math.ceil((nowMs - endOf(s)) / WEEK) * WEEK;
  if (e.zone === 'ny') {
    // Re-anchor to 6pm New York on that day: the UTC hour moves by one across daylight saving.
    const wall = nyLocal(s).slice(9, 13);
    if (wall === '1900') s -= 3600_000;
    if (wall === '1700') s += 3600_000;
  }
  return s;
}
