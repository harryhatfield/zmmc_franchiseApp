/**
 * Customers' planned orders. Pure functions, unit tested in standing-orders.test.ts.
 *
 * A plan is due in a week (Monday to Sunday), not on a day: the orders due that week go on
 * whichever packaging day is set up that week.
 */
import { addDays, daysBetween, mondayOf } from "./dates";

export const FREQUENCY_LABELS = {
  weekly: "Every week",
  fortnightly: "Every two weeks",
  once: "One-off",
} as const;

export type Frequency = keyof typeof FREQUENCY_LABELS;
export const FREQUENCIES = Object.keys(FREQUENCY_LABELS) as Frequency[];

type Plan = { frequency: Frequency; startDate: string; endDate: string | null; stoppedAt?: Date | string | null };

/** Is the plan due in the week containing `date`? */
export function isDueInWeek(plan: Plan, date: string): boolean {
  if (plan.stoppedAt) return false;
  const week = mondayOf(date);
  const first = mondayOf(plan.startDate);
  if (week < first) return false;
  if (plan.endDate && week > mondayOf(plan.endDate)) return false;
  if (plan.frequency === "once") return week === first;
  if (plan.frequency === "fortnightly") return (daysBetween(first, week) / 7) % 2 === 0;
  return true;
}

/** The Mondays of the weeks the plan is next due, from the week containing `from`, up to `count`. */
export function nextDueWeeks(plan: Plan, from: string, count: number, lookAheadWeeks = 26): string[] {
  const out: string[] = [];
  for (let i = 0, week = mondayOf(from); i < lookAheadWeeks && out.length < count; i++, week = addDays(week, 7)) {
    if (isDueInWeek(plan, week)) out.push(week);
  }
  return out;
}

/** Has the plan finished: a one-off whose week has passed, a plan past its end date, or stopped? */
export function isFinished(plan: Plan, today: string): boolean {
  if (plan.stoppedAt) return true;
  const week = mondayOf(today);
  if (plan.frequency === "once") return mondayOf(plan.startDate) < week;
  return Boolean(plan.endDate && mondayOf(plan.endDate) < week);
}

/** Of the given weeks (Mondays, in order), the first `count` the plan is due in. */
export function dueWeeksIn(plan: Plan, weeks: readonly string[], count: number): string[] {
  return weeks.filter((w) => isDueInWeek(plan, w)).slice(0, count);
}
