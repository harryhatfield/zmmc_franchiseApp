import { addDays, dayInWeek, daysBetween } from "./dates";

/**
 * 2027 season figures from ZMMC: batches of 300 birds with a 10% over order,
 * delivered to each farm as a brood of two batches (660 chicks) every two weeks,
 * brooded together for two weeks, then split into batches for pasture.
 * These are defaults for forms. Every value can be changed per brood.
 */
export const BATCH_TARGET_BIRDS = 300;
export const OVER_ORDER_PERCENT = 10;
export const BATCHES_PER_BROOD = 2;
export const DEFAULT_BROODING_DAYS = 14;
export const DELIVERY_INTERVAL_DAYS = 14;
export const DEFAULT_CHICKS_PER_BATCH = Math.round((BATCH_TARGET_BIRDS * (100 + OVER_ORDER_PERCENT)) / 100); // 330
export const DEFAULT_CHICKS_PER_BROOD = DEFAULT_CHICKS_PER_BATCH * BATCHES_PER_BROOD; // 660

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

/** Batch codes for a brood: "2027-01A", "2027-01B", ... */
export function batchCodes(broodCode: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => `${broodCode}${String.fromCharCode(65 + i)}`);
}
