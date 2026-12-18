/**
 * Calendar math on plain ISO dates ("YYYY-MM-DD"), represented internally as
 * whole days since the Unix epoch. Using dates (not timestamps) keeps workload
 * results identical regardless of the server's time zone.
 */
export type ISODate = string;

const DAY_MS = 86_400_000;

export function toDay(d: ISODate): number {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, day) / DAY_MS);
}

export function fromDay(n: number): ISODate {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromDay(toDay(d) + n);
}

/** ISO weekday: 1 = Monday … 7 = Sunday */
export function isoWeekday(dayNum: number): number {
  const js = new Date(dayNum * DAY_MS).getUTCDay(); // 0 = Sunday
  return js === 0 ? 7 : js;
}

/** Today's date in the given IANA time zone. */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): ISODate {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Monday of the ISO week containing d. */
export function startOfWeek(d: ISODate): ISODate {
  const n = toDay(d);
  return fromDay(n - (isoWeekday(n) - 1));
}

export function daysBetween(a: ISODate, b: ISODate): number {
  return toDay(b) - toDay(a);
}

/** Count of working days in [startDay, endDay] (inclusive), optionally skipping excluded days. */
export function countWorkingDays(
  startDay: number,
  endDay: number,
  workingDays: Set<number>,
  excluded?: Set<number>,
): number {
  if (endDay < startDay) return 0;
  const span = endDay - startDay + 1;
  // Fast path for long spans without exclusions.
  if (!excluded || excluded.size === 0) {
    const fullWeeks = Math.floor(span / 7);
    let count = fullWeeks * workingDays.size;
    for (let d = startDay + fullWeeks * 7; d <= endDay; d++) {
      if (workingDays.has(isoWeekday(d))) count++;
    }
    return count;
  }
  let count = 0;
  for (let d = startDay; d <= endDay; d++) {
    if (workingDays.has(isoWeekday(d)) && !excluded.has(d)) count++;
  }
  return count;
}

export function formatDate(d: ISODate | null | undefined, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string {
  if (!d) return "—";
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}
