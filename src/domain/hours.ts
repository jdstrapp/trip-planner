// Opening hours (change N, 16-change-set-dec-12.md). Weekly hours in the place's local time,
// from Google, from Claude, or typed by the owner. Plain rules, no AI: which day, open or closed,
// and whether a planned visit falls outside the hours (a quiet note, never an alert).

/** One opening: day 0 = Sunday … 6 = Saturday; a close at or before the open runs past midnight. */
export type Period = { day: number; open: string; close: string };

/** Stored on the entry as custom_metadata.opening_hours. periods null = looked for, none known. */
export type OpeningHours = {
  periods: Period[] | null;
  source: 'google' | 'claude' | 'owner';
  /** When fetched or edited (ISO). */
  at: string;
  /** Owner-edited hours that Google now shows differently. */
  google_differs?: boolean;
};

/** The metadata key, and the review path for Claude-filled hours. */
export const HOURS_KEY = 'opening_hours';
export const HOURS_AI_PATH = 'custom_metadata.opening_hours';

/** Types that usually keep opening hours. Not stays, transport, tours or "to buy or try". */
export const HOURS_TYPES: readonly string[] = ['Restaurants', 'Activities', 'Sites', 'Museums and galleries', 'Nature and walks', 'Markets', 'Cafés and treats', 'Shopping'];
export const hasHours = (type: string) => HOURS_TYPES.includes(type);

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
/** Display order: Monday first. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const pad = (n: number) => String(n).padStart(2, '0');
const hm = (h: number, m: number) => `${pad(h)}:${pad(m)}`;

/** The weekday of a local date (YYYY-MM-DD). */
export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

/** Google's regularOpeningHours.periods (Places API New) as our periods. Null when none. */
export function fromGoogle(json: unknown): Period[] | null {
  const o = json && typeof json === 'object' ? (json as Record<string, unknown>) : null;
  const list = o && Array.isArray(o.periods) ? o.periods : null;
  if (!list || !list.length) return null;
  const pt = (v: unknown) => {
    const x = v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
    return x && typeof x.day === 'number' ? { day: x.day, h: Number(x.hour ?? 0), m: Number(x.minute ?? 0) } : null;
  };
  const out: Period[] = [];
  for (const p of list) {
    const r = p && typeof p === 'object' ? (p as Record<string, unknown>) : {};
    const open = pt(r.open);
    if (!open) continue;
    const close = pt(r.close);
    // Open with no close: open all day, every day (Google's "open 24 hours").
    if (!close) return [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '00:00', close: '24:00' }));
    out.push({ day: open.day, open: hm(open.h, open.m), close: close.h === 0 && close.m === 0 && close.day !== open.day ? '24:00' : hm(close.h, close.m) });
  }
  return out.length ? sortPeriods(out) : null;
}

function sortPeriods(ps: Period[]): Period[] {
  return [...ps].sort((a, b) => a.day - b.day || a.open.localeCompare(b.open));
}

/** "10:00–14:00, 16:00–21:00", "Closed" or "Open 24 hours" for one weekday. */
export function dayText(periods: Period[], day: number, fmt: (t: string) => string = (t) => t): string {
  const ps = periods.filter((p) => p.day === day);
  if (!ps.length) return 'Closed';
  if (ps.length === 1 && ps[0].open === '00:00' && ps[0].close === '24:00') return 'Open 24 hours';
  return ps.map((p) => `${fmt(p.open)}–${p.close === '24:00' ? fmt('00:00') : fmt(p.close)}`).join(', ');
}

/** The whole week, Monday first: [["Mon", "10:00–14:00"], …]. */
export function weekLines(periods: Period[], fmt?: (t: string) => string): [string, string][] {
  return WEEK.map((d) => [DAY_SHORT[d], dayText(periods, d, fmt)]);
}

/** One part of the compact hours line: "Mon–Fri 10:00–22:00", or "closed Tue". */
export type HoursGroup = { days: number[]; label: string; text: string; closed: boolean };

/** Monday-first runs of days as "Mon–Fri" or "Mon, Wed–Fri". */
function dayRuns(days: number[]): string {
  const idx = days.map((d) => WEEK.indexOf(d)).sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const i of idx) {
    const last = runs[runs.length - 1];
    if (last && i === last[last.length - 1] + 1) last.push(i);
    else runs.push([i]);
  }
  return runs.map((r) => (r.length > 1 ? `${DAY_SHORT[WEEK[r[0]]]}–${DAY_SHORT[WEEK[r[r.length - 1]]]}` : DAY_SHORT[WEEK[r[0]]])).join(', ');
}

/**
 * The week in one line (owner, Dec 13, 2026, option a): days with the same hours together, in
 * week order, closed days last: "Mon–Fri 10:00–22:00 · Sat–Sun 09:00–23:00 · closed Tue", or
 * "Daily 10:00–22:00".
 */
export function groupedHours(periods: Period[], fmt?: (t: string) => string): HoursGroup[] {
  const byText = new Map<string, number[]>();
  for (const d of WEEK) {
    const t = dayText(periods, d, fmt);
    byText.set(t, [...(byText.get(t) ?? []), d]);
  }
  const open: HoursGroup[] = [];
  let closed: HoursGroup | null = null;
  for (const [text, days] of byText) {
    if (text === 'Closed') closed = { days, label: `closed ${dayRuns(days)}`, text: '', closed: true };
    else open.push({ days, label: days.length === 7 ? 'Daily' : dayRuns(days), text, closed: false });
  }
  open.sort((a, b) => WEEK.indexOf(a.days[0]) - WEEK.indexOf(b.days[0]));
  if (closed && closed.days.length === 7) closed.label = 'Closed every day';
  return closed ? [...open, closed] : open;
}

/** A group as text: "Mon–Fri 10:00–22:00" or "closed Tue". */
export const groupText = (g: HoursGroup) => (g.closed ? g.label : `${g.label} ${g.text}`);

/** The week as editable text, one day per line: "Mon: 10:00-14:00, 16:00-21:00". */
export function toText(periods: Period[]): string {
  return weekLines(periods, (t) => t)
    .map(([d, t]) => `${d}: ${t.replace(/–/g, '-')}`)
    .join('\n');
}

const DAY_NAMES: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** "9", "9:30", "0930", "21h" -> "HH:MM", or null. */
function clock(raw: string): string | null {
  const m = raw.trim().toLowerCase().match(/^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|h)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return hm(h, min);
}

/** "Mon", "Mon-Fri", "Sat, Sun", "Daily", "Weekdays" -> weekdays. */
function daysIn(raw: string): number[] | null {
  const s = raw.trim().toLowerCase();
  if (/^(daily|every ?day|all days)$/.test(s)) return [0, 1, 2, 3, 4, 5, 6];
  if (/^weekdays$/.test(s)) return [1, 2, 3, 4, 5];
  if (/^weekends?$/.test(s)) return [0, 6];
  const out = new Set<number>();
  for (const part of s.split(/[,&/]| and /).map((x) => x.trim()).filter(Boolean)) {
    const range = part.match(/^([a-z]{3})[a-z]*\s*(?:-|–|to)\s*([a-z]{3})[a-z]*$/);
    if (range) {
      const a = DAY_NAMES[range[1]];
      const b = DAY_NAMES[range[2]];
      if (a === undefined || b === undefined) return null;
      for (let d = a; ; d = (d + 1) % 7) {
        out.add(d);
        if (d === b) break;
      }
      continue;
    }
    const one = DAY_NAMES[part.slice(0, 3)];
    if (one === undefined || !/^[a-z]+$/.test(part)) return null;
    out.add(one);
  }
  return out.size ? [...out] : null;
}

/**
 * Typed hours, one rule per line or separated by ";": "Mon-Fri: 9:00-17:00", "Sat 10-14",
 * "Sun: closed", "Daily 8:00-22:00". Days not mentioned are closed. Returns the periods or an
 * error that names the line.
 */
export function parseHours(text: string): { ok: true; periods: Period[] } | { ok: false; error: string } {
  const lines = text.split(/\n|;/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { ok: false, error: 'Type the hours, e.g. "Mon-Fri: 9:00-17:00" and "Sun: closed".' };
  const byDay = new Map<number, Period[]>();
  for (const line of lines) {
    // "Days: hours", else "Days hours" where the hours start with a digit, "closed" or "open".
    const m = line.match(/^([^:\d]+?):\s*(.+)$/) ?? line.match(/^([A-Za-z ,&/–-]+?)\s+((?:\d|closed|open|24).*)$/i);
    const days = m ? daysIn(m[1]) : null;
    if (!m || !days) return { ok: false, error: `"${line}": start with the day, e.g. "Mon-Fri: 9:00-17:00".` };
    const rest = m[2].trim().toLowerCase();
    const periods: Omit<Period, 'day'>[] = [];
    if (/^closed$/.test(rest)) {
      // no periods
    } else if (/^(open )?24 ?(hours|h)$/.test(rest)) {
      periods.push({ open: '00:00', close: '24:00' });
    } else {
      for (const span of rest.split(',').map((x) => x.trim()).filter(Boolean)) {
        const [a, b] = span.split(/\s*(?:-|–|to)\s*/);
        const open = a ? clock(a) : null;
        const close = b ? clock(b) : null;
        if (!open || !close) return { ok: false, error: `"${span}": write times as 10:00-14:00.` };
        periods.push({ open, close: close === '00:00' ? '24:00' : close });
      }
    }
    for (const d of days) byDay.set(d, periods.map((p) => ({ day: d, ...p })));
  }
  return { ok: true, periods: sortPeriods([...byDay.values()].flat()) };
}

/** Same hours, whatever the order. */
export function sameHours(a: Period[] | null, b: Period[] | null): boolean {
  const key = (ps: Period[] | null) => JSON.stringify(ps ? sortPeriods(ps) : null);
  return key(a) === key(b);
}

/**
 * New hours from Google, merged with what the entry has: the owner's own hours are never
 * replaced (the app only notes that Google differs); Google replaces its own or Claude's hours;
 * no hours from Google keep Claude's.
 */
export function mergeGoogle(current: OpeningHours | null | undefined, google: Period[] | null, now = new Date()): OpeningHours {
  if (current?.source === 'owner') return { ...current, google_differs: google ? !sameHours(current.periods, google) : false };
  if (!google && current?.source === 'claude' && current.periods) return current;
  return { periods: google, source: 'google', at: now.toISOString() };
}

/**
 * A planned visit outside the hours: "Closed on Mondays" or "Outside opening hours (…)". Null
 * when the hours are unknown or the visit fits. Times are local "HH:MM"; end may be missing.
 */
export function visitNote(h: OpeningHours | null | undefined, date: string, start: string, end: string | null, fmt: (t: string) => string = (t) => t): string | null {
  if (!h?.periods) return null;
  const w = weekdayOf(date);
  const s = toMin(start);
  let e = end ? toMin(end) : s;
  if (e < s) e += 1440;
  const spans: [number, number][] = [];
  for (const p of h.periods) {
    const o = toMin(p.open);
    let c = p.close === '24:00' ? 1440 : toMin(p.close);
    if (c <= o) c += 1440;
    if (p.day === w) spans.push([o, c]);
    if (p.day === (w + 6) % 7 && c > 1440) spans.push([o - 1440, c - 1440]); // last night's late hours
  }
  if (spans.some(([o, c]) => o <= s && e <= c)) return null;
  const today = h.periods.filter((p) => p.day === w);
  if (!today.length && !spans.length) return `Closed on ${DAY_SHORT[w]}days: check before you go.`;
  return `Outside opening hours (${dayText(h.periods, w, fmt)}): check before you go.`;
}

/** Hours to fetch again: a trip starting within 14 days, Google's hours more than 7 days old. */
export function hoursStale(h: OpeningHours | null | undefined, tripStart: string | null, today: string, now = new Date()): boolean {
  // The owner's own hours are kept; they are compared with Google only on a new lookup.
  if (!h || !tripStart || h.source === 'owner') return false;
  const daysToTrip = (Date.parse(`${tripStart}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  if (daysToTrip > 14) return false;
  return now.getTime() - Date.parse(h.at) > 7 * 86_400_000;
}
