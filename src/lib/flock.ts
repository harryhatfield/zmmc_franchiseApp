import { addDays, dayInWeek, daysBetween, mondayOf } from "./dates";

/**
 * 2027 season figures from ZMMC: each farm gets a chick delivery (a brood) of 660
 * every two weeks (two batches of 300 plus a 10% over order). The brood is brooded
 * together for two weeks, then split into two batches for pasture, slaughtered at
 * 9 and 10 weeks old by default (11 and 12 weeks can be chosen instead).
 * These are defaults for forms. The farmer can change every value.
 */
export const BATCH_TARGET_BIRDS = 300;
export const OVER_ORDER_PERCENT = 10;
export const BATCHES_PER_BROOD = 2;
export const DEFAULT_BROODING_DAYS = 14;
export const DELIVERY_INTERVAL_DAYS = 14;
export const DEFAULT_CHICKS_PER_BATCH = Math.round((BATCH_TARGET_BIRDS * (100 + OVER_ORDER_PERCENT)) / 100); // 330
export const DEFAULT_CHICKS_PER_BROOD = DEFAULT_CHICKS_PER_BATCH * BATCHES_PER_BROOD; // 660

/** Slaughter age in weeks from arrival. The first batch of a brood defaults to 9, the second to 10. */
export const GROW_OUT_WEEK_OPTIONS = [9, 10, 11, 12] as const;
export type GrowOutWeeks = (typeof GROW_OUT_WEEK_OPTIONS)[number];
export const DEFAULT_GROW_OUT_WEEKS: readonly GrowOutWeeks[] = [9, 10];

export function isGrowOutWeeks(n: number): n is GrowOutWeeks {
  return (GROW_OUT_WEEK_OPTIONS as readonly number[]).includes(n);
}

/** Default grow-out for the batch at `index` in a split: 9, 10, then 11, 12. */
export function defaultGrowOutWeeks(index: number): GrowOutWeeks {
  const n = DEFAULT_GROW_OUT_WEEKS[0] + index;
  return isGrowOutWeeks(n) ? n : GROW_OUT_WEEK_OPTIONS[GROW_OUT_WEEK_OPTIONS.length - 1];
}

/** The target slaughter week (its Monday) for chicks that arrived on `arrivalDate`. */
export function targetSlaughterWeekFor(arrivalDate: string, growOutWeeks: number): string {
  return mondayOf(addDays(arrivalDate, growOutWeeks * 7));
}

export const BREED_LABELS = {
  hubbard_787: "Hubbard 787",
  hubbard_757: "Hubbard 757",
} as const;

export const BROOD_STATUS_LABELS = {
  brooding: "Brooding",
  split: "Split into batches",
} as const;

export const BATCH_STAGE_LABELS = {
  brooder: "Brooder",
  pasture: "On pasture",
  processed: "Processed",
  closed: "Closed",
} as const;

export const SEASON_STATUS_LABELS = {
  planning: "Planning",
  active: "Current",
  closed: "Closed",
} as const;

/** Split `total` birds into `parts` batches as evenly as possible, larger batches first. */
export function splitEvenly(total: number, parts: number): number[] {
  if (!Number.isInteger(total) || total < 0) throw new RangeError("total must be a whole number");
  if (!Number.isInteger(parts) || parts < 1) throw new RangeError("parts must be at least 1");
  const base = Math.floor(total / parts);
  const extra = total % parts;
  return Array.from({ length: parts }, (_, i) => base + (i < extra ? 1 : 0));
}

/** The day the brood is due to be split (arrival plus brooding days). */
export function broodSplitDueDate(arrivalDate: string, broodingDays: number): string {
  return addDays(arrivalDate, broodingDays);
}

/** Day of brooding, counting arrival day as day 1. Null before arrival. */
export function broodingDay(arrivalDate: string, today: string): number | null {
  const n = daysBetween(arrivalDate, today);
  return n < 0 ? null : n + 1;
}

/** The farm's slaughter date in a target slaughter week (stored as that week's Monday). */
export function slaughterDate(targetSlaughterWeek: string, slaughterWeekday: number): string {
  return dayInWeek(targetSlaughterWeek, slaughterWeekday);
}

/**
 * Birds still alive in a brood: delivered minus brooding deaths.
 * Batch sizes at the split may not exceed this.
 */
export function birdsAvailableToSplit(chicksDelivered: number, broodingDeaths: number): number {
  return Math.max(0, chicksDelivered - broodingDeaths);
}

/** Display name for a brood: "2027-01" is "Brood 01" (the season is shown alongside). */
export function broodLabel(code: string): string {
  const dash = code.lastIndexOf("-");
  return `Brood ${dash === -1 ? code : code.slice(dash + 1)}`;
}

/** Next brood code for a season, e.g. "2027-01", "2027-02". */
export function nextBroodCode(year: number, existingCodes: string[]): string {
  const prefix = `${year}-`;
  const used = existingCodes
    .filter((c) => c.startsWith(prefix))
    .map((c) => Number.parseInt(c.slice(prefix.length), 10))
    .filter((n) => Number.isInteger(n));
  const next = (used.length ? Math.max(...used) : 0) + 1;
  return `${prefix}${String(next).padStart(2, "0")}`;
}

/**
 * Batch numbers run through the season in slaughter order, followed by the
 * two-digit year: 0127 is the first batch of 2027, 0227 the second, and so on.
 */
export function batchNumber(sequence: number, year: number): string {
  return `${String(sequence).padStart(2, "0")}${String(year % 100).padStart(2, "0")}`;
}

/** The sequence part of a batch number for `year`, or null if it belongs to another year. */
export function batchSequence(code: string, year: number): number | null {
  const yy = String(year % 100).padStart(2, "0");
  if (!/^\d{4,}$/.test(code) || !code.endsWith(yy)) return null;
  return Number.parseInt(code.slice(0, -2), 10);
}

/** The next `count` batch numbers for `year`, after those already used. */
export function nextBatchNumbers(year: number, existingCodes: string[], count: number): string[] {
  const used = existingCodes.map((c) => batchSequence(c, year)).filter((n): n is number => n !== null);
  const start = (used.length ? Math.max(...used) : 0) + 1;
  return Array.from({ length: count }, (_, i) => batchNumber(start + i, year));
}
