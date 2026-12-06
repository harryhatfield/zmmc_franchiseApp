import { addDays, isIsoDate, mondayOf } from "./dates";
import {
  BATCHES_PER_BROOD,
  DEFAULT_CHICKS_PER_BROOD,
  DEFAULT_GROW_OUT_WEEKS,
  DELIVERY_INTERVAL_DAYS,
  isGrowOutWeeks,
  splitEvenly,
  targetSlaughterWeekFor,
} from "./flock";

/**
 * Season planner. Works back from the birds a farm is aiming for at slaughter:
 * with the expected mortality, how many deliveries are needed, how many slaughter
 * weeks that makes (one batch a week: a delivery every two weeks, split into two
 * batches slaughtered a week apart), and when the season starts and ends.
 * Pure functions, used on the server and in the browser as the farmer types.
 */

export const PLAN_DEFAULTS = {
  targetBirds: 10_000,
  mortalityBps: 700,
  chicksPerDelivery: DEFAULT_CHICKS_PER_BROOD,
  growOutWeeks: [DEFAULT_GROW_OUT_WEEKS[0], DEFAULT_GROW_OUT_WEEKS[1]] as [number, number],
} as const;

export const PLAN_LIMITS = {
  targetBirds: { min: 1, max: 200_000 },
  mortalityBps: { min: 0, max: 5_000 },
  chicksPerDelivery: { min: 1, max: 20_000 },
  maxDeliveries: 52,
} as const;

/** Default first delivery for a season with no plan or deliveries: the week of 25 January. */
export function defaultFirstDelivery(year: number): string {
  return mondayOf(`${year}-01-25`);
}

/** Mortality rates compared side by side on the planner. */
export const SCENARIO_MORTALITY_BPS = [300, 500, 700, 1000, 1500] as const;

export type PlanInput = {
  targetBirds: number;
  mortalityBps: number;
  chicksPerDelivery: number;
  /** Date of the first chick delivery. */
  firstDelivery: string;
  /** Slaughter age of the first and second batch of each delivery. */
  growOutWeeks: [number, number];
  /** Optional: the last slaughter must be in or before the week of this date. */
  finishBy: string | null;
};

export type PlannedDelivery = {
  number: number;
  date: string;
  chicks: number;
  /** Monday of each batch's slaughter week, first batch first. */
  slaughterWeeks: string[];
  birdsAtSlaughter: number;
};

export type SeasonPlan = {
  birdsPerDelivery: number;
  birdsPerBatch: number[];
  deliveriesNeeded: number;
  slaughterWeeks: number;
  deliveries: PlannedDelivery[];
  lastDelivery: string | null;
  firstSlaughterWeek: string | null;
  lastSlaughterWeek: string | null;
  projectedBirds: number;
  /** True when the target cannot be reached within PLAN_LIMITS.maxDeliveries. */
  capped: boolean;
  window: PlanWindow | null;
};

export type PlanWindow = {
  finishByWeek: string;
  /** Deliveries whose last batch is slaughtered by finishByWeek. */
  maxDeliveries: number;
  lastDeliveryBy: string | null;
  fits: boolean;
  /** Birds the window gives at this mortality and delivery size. */
  birdsInWindow: number;
  /** Chicks per delivery needed to reach the target within the window, if any fit. */
  chicksPerDeliveryNeeded: number | null;
  /** Highest mortality (basis points) that still reaches the target within the window at this delivery size; null if none. */
  mortalityNeededBps: number | null;
};

/** Birds expected at slaughter from `chicks` at a mortality of `bps` basis points, rounded down. */
export function birdsAtSlaughter(chicks: number, bps: number): number {
  return Math.floor((chicks * (10_000 - bps)) / 10_000);
}

/** The first problem with a plan's inputs, or null. */
export function planInputError(input: PlanInput): string | null {
  const { targetBirds, mortalityBps, chicksPerDelivery, growOutWeeks } = input;
  const whole = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
  if (!whole(targetBirds, PLAN_LIMITS.targetBirds.min, PLAN_LIMITS.targetBirds.max)) {
    return `Birds aimed for must be a whole number from 1 to ${PLAN_LIMITS.targetBirds.max.toLocaleString("en-GB")}.`;
  }
  if (!whole(mortalityBps, PLAN_LIMITS.mortalityBps.min, PLAN_LIMITS.mortalityBps.max)) {
    return "Mortality aim must be from 0% to 50%.";
  }
  if (!whole(chicksPerDelivery, PLAN_LIMITS.chicksPerDelivery.min, PLAN_LIMITS.chicksPerDelivery.max)) {
    return `Chicks per delivery must be a whole number from 1 to ${PLAN_LIMITS.chicksPerDelivery.max.toLocaleString("en-GB")}.`;
  }
  if (!isIsoDate(input.firstDelivery)) return "Enter the date of the first delivery.";
  if (!growOutWeeks.every(isGrowOutWeeks)) return "Slaughter ages must be 9, 10, 11 or 12 weeks.";
  if (growOutWeeks[1] < growOutWeeks[0]) return "The second batch cannot be slaughtered younger than the first.";
  if (input.finishBy !== null) {
    if (!isIsoDate(input.finishBy)) return "Enter a valid finish date, or leave it empty.";
    if (input.finishBy < input.firstDelivery) return "The finish date must be after the first delivery.";
  }
  return null;
}

function delivery(input: PlanInput, index: number): PlannedDelivery {
  const date = addDays(input.firstDelivery, index * DELIVERY_INTERVAL_DAYS);
  return {
    number: index + 1,
    date,
    chicks: input.chicksPerDelivery,
    slaughterWeeks: input.growOutWeeks.map((w) => targetSlaughterWeekFor(date, w)),
    birdsAtSlaughter: birdsAtSlaughter(input.chicksPerDelivery, input.mortalityBps),
  };
}

function planWindow(input: PlanInput, perDelivery: number): PlanWindow | null {
  if (!input.finishBy) return null;
  const finishByWeek = mondayOf(input.finishBy);
  const lastAge = Math.max(...input.growOutWeeks);
  let maxDeliveries = 0;
  while (
    maxDeliveries < PLAN_LIMITS.maxDeliveries &&
    targetSlaughterWeekFor(addDays(input.firstDelivery, maxDeliveries * DELIVERY_INTERVAL_DAYS), lastAge) <= finishByWeek
  ) {
    maxDeliveries++;
  }
  const survival = (10_000 - input.mortalityBps) / 10_000;
  const needed = perDelivery > 0 ? Math.ceil(input.targetBirds / perDelivery) : Infinity;
  return {
    finishByWeek,
    maxDeliveries,
    lastDeliveryBy: maxDeliveries > 0 ? addDays(input.firstDelivery, (maxDeliveries - 1) * DELIVERY_INTERVAL_DAYS) : null,
    fits: needed <= maxDeliveries,
    birdsInWindow: maxDeliveries * perDelivery,
    chicksPerDeliveryNeeded:
      maxDeliveries > 0 && survival > 0 ? Math.ceil(input.targetBirds / (maxDeliveries * survival)) : null,
    mortalityNeededBps: maxMortalityFor(input.targetBirds, maxDeliveries, input.chicksPerDelivery),
  };
}

function maxMortalityFor(target: number, deliveries: number, chicks: number): number | null {
  if (deliveries <= 0) return null;
  // Largest whole bps with deliveries * birdsAtSlaughter(chicks, bps) >= target.
  let lo = -1;
  let hi = 10_000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (deliveries * birdsAtSlaughter(chicks, mid) >= target) lo = mid;
    else hi = mid;
  }
  return lo >= 0 ? lo : null;
}

/** Work out the season from the plan's inputs (which must pass planInputError). */
export function planSeason(input: PlanInput): SeasonPlan {
  const perDelivery = birdsAtSlaughter(input.chicksPerDelivery, input.mortalityBps);
  const perBatch = splitEvenly(input.chicksPerDelivery, BATCHES_PER_BROOD).map((c) => birdsAtSlaughter(c, input.mortalityBps));
  const exact = perDelivery > 0 ? Math.ceil(input.targetBirds / perDelivery) : Infinity;
  const count = Math.min(exact, PLAN_LIMITS.maxDeliveries);
  const deliveries = Array.from({ length: count }, (_, i) => delivery(input, i));
  const weeks = new Set(deliveries.flatMap((d) => d.slaughterWeeks));
  const sortedWeeks = [...weeks].sort();
  return {
    birdsPerDelivery: perDelivery,
    birdsPerBatch: perBatch,
    deliveriesNeeded: count,
    slaughterWeeks: weeks.size,
    deliveries,
    lastDelivery: deliveries.at(-1)?.date ?? null,
    firstSlaughterWeek: sortedWeeks[0] ?? null,
    lastSlaughterWeek: sortedWeeks.at(-1) ?? null,
    projectedBirds: count * perDelivery,
    capped: exact > PLAN_LIMITS.maxDeliveries,
    window: planWindow(input, perDelivery),
  };
}

/** The same plan at other mortality rates, for comparison. */
export function mortalityScenarios(input: PlanInput, rates: readonly number[] = SCENARIO_MORTALITY_BPS) {
  const all = [...new Set([...rates, input.mortalityBps])].sort((a, b) => a - b);
  return all.map((bps) => ({ mortalityBps: bps, isAim: bps === input.mortalityBps, plan: planSeason({ ...input, mortalityBps: bps }) }));
}
