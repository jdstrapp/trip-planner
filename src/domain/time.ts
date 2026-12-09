// Typed time parsing, 12/24-hour display, and conversion between local wall time in a
// time zone (IANA name or explicit offset like +07:00) and UTC instants.
// Deterministic code only: no AI, no device-time-zone assumptions.

export type TimeFormat = '12h' | '24h';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Parses typed times. Accepts 15:30, 1530, 930, 15h30, 3:30 pm, 3:30pm, 4pm, 4 p.m., 12am.
 * Returns "HH:MM" (24-hour), '' for empty input, or null when invalid (never guesses).
 */
export function parseTypedTime(input: string): string | null {
  const s = input.trim().toLowerCase().replace(/\./g, '');
  if (!s) return '';
  const m = /^(\d{1,2})(?:[:h]?(\d{2}))?\s*(am|pm|a|p)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = m[3];
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap.startsWith('p') && h < 12) h += 12;
    if (ap.startsWith('a') && h === 12) h = 0;
  }
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** "15:30" -> "15:30" (24h) or "3:30 pm" (12h). */
export function formatTime(hhmm: string, format: TimeFormat): string {
  const m = /^(\d{2}):(\d{2})/.exec(hhmm);
  if (!m) return '';
  if (format === '24h') return `${m[1]}:${m[2]}`;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
}

const OFFSET = /^([+-])(\d{2}):(\d{2})$/;

export function isValidTimeZone(zone: string): boolean {
  if (OFFSET.test(zone)) {
    const [, , h, m] = OFFSET.exec(zone)!;
    return Number(h) <= 14 && Number(m) <= 59;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone.includes('/') || zone === 'UTC';
  } catch {
    return false;
  }
}

/** Offset of the zone from UTC at a given instant, in minutes (e.g. +420 for UTC+7). */
export function zoneOffsetMinutes(zone: string, instant: Date): number {
  const fixed = OFFSET.exec(zone);
  if (fixed) {
    const sign = fixed[1] === '-' ? -1 : 1;
    return sign * (Number(fixed[2]) * 60 + Number(fixed[3]));
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/**
 * Local wall time (date "YYYY-MM-DD", time "HH:MM") in a zone -> UTC ISO string.
 * In a spring-forward gap the time is moved forward by the gap; in a fall-back overlap
 * the earlier (first) occurrence is used. Both are deterministic and documented.
 */
export function localToUtc(date: string, time: string, zone: string): string {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // Two passes resolve the offset at the target instant.
  let guess = wall - zoneOffsetMinutes(zone, new Date(wall)) * 60_000;
  const second = wall - zoneOffsetMinutes(zone, new Date(guess)) * 60_000;
  if (second !== guess) {
    // Overlap or gap: prefer the earlier valid instant whose local time matches,
    // otherwise (gap) the later interpretation, which reads as the time pushed forward.
    const candidates = [guess, second].sort((a, b) => a - b);
    const matching = candidates.filter(
      (c) => c + zoneOffsetMinutes(zone, new Date(c)) * 60_000 === wall,
    );
    guess = matching.length ? matching[0] : Math.max(...candidates);
  }
  return new Date(guess).toISOString();
}

/** UTC instant -> local { date, time } in a zone. */
export function utcToLocal(iso: string, zone: string): { date: string; time: string } {
  const instant = new Date(iso);
  const local = new Date(instant.getTime() + zoneOffsetMinutes(zone, instant) * 60_000);
  const s = local.toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

/** Short label for a zone: "Lisbon", "Ho Chi Minh", "UTC+07:00". */
export function zoneLabel(zone: string): string {
  if (OFFSET.test(zone)) return `UTC${zone}`;
  return zone.split('/').pop()!.replace(/_/g, ' ');
}

/** The browser's zone, used as the default for new trips. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
