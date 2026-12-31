/**
 * The slaughter day report for an inspector: pure helpers, unit tested in slaughter-report.test.ts.
 * The records themselves are gathered in src/server/data/slaughter-report.ts.
 */
import { KNIFE_EVERY } from "./assist";

export const LOG_STAGES = ["Slaughter", "Evisceration", "Pre-chill", "Chiller", "Packing", "Van"] as const;
export type LogStage = (typeof LOG_STAGES)[number];

export type LogEntry = {
  id: string;
  /** When the button was tapped, on the iPad or phone. */
  at: string;
  /** When it reached the server. */
  saved: string;
  stage: LogStage;
  what: string;
  /** For example "Chiller 3.6 °C". */
  temperature: string | null;
  who: string;
  /** A problem, or an entry later taken off the count. */
  flag: "problem" | "corrected" | null;
};

/** Longer than this between the tap and the server means the entry was made without signal. */
export const LATE_MINUTES = 2;
export const isLate = (e: Pick<LogEntry, "at" | "saved">) => Date.parse(e.saved) - Date.parse(e.at) > LATE_MINUTES * 60_000;

export type KnifeRecord = {
  birds: number;
  changes: number;
  /** Most birds done on one knife. */
  longestRun: number;
  /** Times a bird followed a reject with no knife change in between. */
  missedAfterReject: number;
  ok: boolean;
};

/** Knife changes against birds. At evisceration: every 5 birds, and after every whole or part reject. The slaughter-man: every 50. */
export function knifeRecord(birds: readonly { at: Date; rejected: boolean }[], changes: readonly Date[], every: number = KNIFE_EVERY): KnifeRecord {
  const steps = [...birds.map((b) => ({ at: b.at.getTime(), bird: b })), ...changes.map((c) => ({ at: c.getTime(), bird: null }))].sort((a, b) => a.at - b.at);
  let run = 0;
  let longestRun = 0;
  let afterReject = false;
  let missedAfterReject = 0;
  for (const { bird } of steps) {
    if (!bird) {
      run = 0;
      afterReject = false;
      continue;
    }
    if (afterReject) missedAfterReject += 1;
    run += 1;
    longestRun = Math.max(longestRun, run);
    afterReject = bird.rejected;
  }
  return { birds: birds.length, changes: changes.length, longestRun, missedAfterReject, ok: longestRun <= every && missedAfterReject === 0 };
}

const TICK_MINUTES = [5, 15, 30, 60, 120, 240, 360, 720, 1440];

/** Minutes past midnight in the UK. */
function ukMinutes(ms: number): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false }).format(ms).split(":").map(Number);
  return h * 60 + m;
}

/** Round UK clock times between two moments for a chart's axis: no more than `most`. */
export function timeTicks(from: number, to: number, most = 8): number[] {
  const span = (to - from) / 60_000;
  const step = TICK_MINUTES.find((s) => span / s <= most - 1) ?? Math.ceil(span / (most - 1) / 1440) * 1440;
  const start = Math.ceil(from / 60_000) * 60_000;
  const first = start + ((step - (ukMinutes(start) % step)) % step) * 60_000;
  const ticks: number[] = [];
  for (let t = first; t <= to; t += step * 60_000) ticks.push(t);
  return ticks;
}
