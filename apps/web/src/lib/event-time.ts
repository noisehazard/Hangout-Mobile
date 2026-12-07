// Time wording for hangouts, in the spirit of apps/mobile/src/lib/eventTime.ts (live = started and not ended),
// but with clock times ("Tonight 19:00") because web cards sit next to each other and relative times jump.

const pad = (n: number) => String(n).padStart(2, '0');

/** A datetime-local input value ("2031-02-03T19:30") in the browser's zone. */
export function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayIndex = (d: Date) => Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000);
const weekday = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short' });

export function isLive(startIso: string, endIso: string, now: number = Date.now()): boolean {
  return Date.parse(startIso) <= now && now < Date.parse(endIso);
}

/** "Happening now", "Today 16:30", "Tonight 19:00", "Tomorrow 08:00", "Wed 20:00", "Mon 30 Nov 20:00". */
export function whenLabel(startIso: string, endIso: string, now: number = Date.now()): string {
  if (isLive(startIso, endIso, now)) return 'Happening now';
  const start = new Date(startIso);
  // Local-calendar day difference (DST-safe: compares midnights rounded to whole days).
  const days = Math.round(dayIndex(start) - dayIndex(new Date(now)));
  if (days <= 0) return `${start.getHours() >= 17 ? 'Tonight' : 'Today'} ${clock(start)}`;
  if (days === 1) return `Tomorrow ${clock(start)}`;
  if (days < 7) return `${weekday(start)} ${clock(start)}`;
  const date = start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `${weekday(start)} ${date} ${clock(start)}`;
}

/** Short form for map pins: "Now", "19:00", "Tmrw", "Wed", "30 Nov". */
export function pinTimeLabel(startIso: string, endIso: string, now: number = Date.now()): string {
  if (isLive(startIso, endIso, now)) return 'Now';
  const start = new Date(startIso);
  const days = Math.round(dayIndex(start) - dayIndex(new Date(now)));
  if (days <= 0) return clock(start);
  if (days === 1) return 'Tmrw';
  if (days < 7) return weekday(start);
  return start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** "Tonight 19:00 – 22:00", "Tonight 22:00 – Sun 02:00", "Happening now · until 17:00". */
export function whenRange(startIso: string, endIso: string, now: number = Date.now()): string {
  const end = new Date(endIso);
  if (isLive(startIso, endIso, now)) return `Happening now · until ${clock(end)}`;
  const sameDay = dayIndex(end) === dayIndex(new Date(startIso));
  return `${whenLabel(startIso, endIso, now)} – ${sameDay ? '' : `${weekday(end)} `}${clock(end)}`;
}

/** The home zone for server-rendered times (link previews, the first paint), where the visitor's zone is unknown. */
export const SITE_TIME_ZONE = 'Europe/Chisinau';

/** "Sat 28 Nov, 19:00" in `timeZone`: no relative words, so it stays true in a cached link preview. */
export function absoluteWhen(iso: string, timeZone: string = SITE_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('weekday')} ${get('day')} ${get('month')}, ${get('hour')}:${get('minute')}`;
}

/** The big weekday and the 24-hour time for a card's flyer, in `timeZone` like `absoluteWhen`. */
export function flyerParts(iso: string, timeZone: string = SITE_TIME_ZONE): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '';
  return { day: get('weekday'), time: `${get('hour')}:${get('minute')}` };
}
