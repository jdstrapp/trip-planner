// Calendar-date arithmetic on ISO dates (YYYY-MM-DD), independent of the device time zone.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(s: string): boolean {
  const m = ISO_DATE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function toUtc(s: string): number {
  const m = ISO_DATE.exec(s);
  if (!m || !isIsoDate(s)) throw new Error(`Not an ISO date: ${s}`);
  return Date.UTC(+m[1], +m[2] - 1, +m[3]);
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return fromUtc(toUtc(date) + days * 86_400_000);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Today's date in a time zone (the owner's planning "today"). */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Sat, May 4" (withWeekday) or "May 4"; adds the year when asked. */
export function formatDate(date: string, opts: { weekday?: boolean; year?: boolean } = {}): string {
  const ms = toUtc(date);
  const d = new Date(ms);
  const base = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  const withYear = opts.year ? `${base}, ${d.getUTCFullYear()}` : base;
  return opts.weekday ? `${WEEKDAYS[d.getUTCDay()]}, ${withYear}` : withYear;
}

/** "May 1 – 12, 2030", "Apr 28 – May 3, 2030", "Dec 28, 2030 – Jan 4, 2031". */
export function formatDateRange(start: string, end: string): string {
  const s = new Date(toUtc(start));
  const e = new Date(toUtc(end));
  if (s.getUTCFullYear() !== e.getUTCFullYear()) {
    return `${formatDate(start, { year: true })} – ${formatDate(end, { year: true })}`;
  }
  if (s.getUTCMonth() === e.getUTCMonth()) {
    return `${MONTHS[s.getUTCMonth()]} ${s.getUTCDate()} – ${e.getUTCDate()}, ${e.getUTCFullYear()}`;
  }
  return `${formatDate(start)} – ${formatDate(end)}, ${e.getUTCFullYear()}`;
}

export function monthName(month: number): string {
  return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
    'October', 'November', 'December'][month - 1];
}
