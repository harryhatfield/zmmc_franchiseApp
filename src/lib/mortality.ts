/** Benchmark batch mortality is around 5%. Alert when a batch passes this, network wide. */
export const DEFAULT_MORTALITY_ALERT_BPS = 700;

/** True when deaths reach the threshold, compared in integers: deaths / placed >= bps / 10000. */
export function isOverMortalityThreshold(deaths: number, chicksPlaced: number, thresholdBps: number): boolean {
  if (chicksPlaced <= 0) return false;
  return deaths * 10_000 >= chicksPlaced * thresholdBps;
}
