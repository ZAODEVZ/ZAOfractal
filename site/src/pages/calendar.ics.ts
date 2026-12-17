import { toICS } from '../lib/calendar';

// /calendar.ics: subscribe once, and every event below shows up in your own calendar.
export function GET() {
  return new Response(toICS(), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
  });
}
