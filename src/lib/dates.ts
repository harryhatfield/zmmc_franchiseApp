/**
 * Calendar dates as ISO strings (YYYY-MM-DD), matching Postgres `date` columns.
 * All arithmetic is done in UTC on the date alone, so there are no clock or
 * daylight saving surprises. "Today" is taken in Europe/London.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function toUtc(value: string): Date {
  if (!isIsoDate(value)) throw new RangeError(`Not a date: ${value}`);
  return new Date(`${value}T00:00:00Z`);
}

function fromUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(value: string, days: number): string {
  const d = toUtc(value);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUtc(d);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000);
}

/** ISO weekday: 1 = Monday ... 7 = Sunday. */
export function isoWeekday(value: string): number {
  const day = toUtc(value).getUTCDay();
  return day === 0 ? 7 : day;
}

/** The Monday of the week containing `value`. */
export function mondayOf(value: string): string {
  return addDays(value, 1 - isoWeekday(value));
}

/** The date of `weekday` (1 to 7) in the week containing `value`. */
export function dayInWeek(value: string, weekday: number): string {
  return addDays(mondayOf(value), weekday - 1);
}

/** Today's date in Europe/London. */
export function todayInLondon(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

export function weekdayName(weekday: number): string {
  return WEEKDAY_NAMES[weekday - 1] ?? "";
}
