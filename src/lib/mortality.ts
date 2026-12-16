/** Benchmark batch mortality is around 5%. Alert when a batch passes this, network wide. */
export const DEFAULT_MORTALITY_ALERT_BPS = 700;

/** True when deaths reach the threshold, compared in integers: deaths / placed >= bps / 10000. */
export function isOverMortalityThreshold(deaths: number, chicksPlaced: number, thresholdBps: number): boolean {
  if (chicksPlaced <= 0) return false;
  return deaths * 10_000 >= chicksPlaced * thresholdBps;
}

export const MORTALITY_CAUSE_LABELS = {
  unknown: "Unknown",
  predator: "Predator",
  heat: "Heat",
  culled: "Culled",
  other: "Other",
} as const;

export type MortalityCause = keyof typeof MORTALITY_CAUSE_LABELS;

/** Mortality as basis points of `of` (1.8% = 180), rounded down. */
export function mortalityBps(deaths: number, of: number): number {
  if (of <= 0) return 0;
  return Math.floor((deaths * 10_000) / of);
}

export type BatchMortality = {
  /** This batch's even share of the deaths while the brood was brooding. */
  broodingShare: number;
  /** Deaths recorded against this batch since the split. */
  ownDeaths: number;
  /** broodingShare + ownDeaths. */
  deaths: number;
  /** Birds the batch is accountable for since arrival: birds at the split plus its brooding share. */
  startingBirds: number;
  /** Birds alive now: birds at the split minus deaths since. */
  alive: number;
};

/**
 * Brooding deaths are shared evenly across a brood's batches (any odd one falls to
 * the first batches), so each batch's mortality covers its whole life since arrival.
 * `batches` must be in batch number order.
 */
export function batchMortality(
  broodingDeaths: number,
  batches: readonly { chicksPlaced: number; ownDeaths: number }[],
): BatchMortality[] {
  if (batches.length === 0) return [];
  const base = Math.floor(broodingDeaths / batches.length);
  const extra = broodingDeaths % batches.length;
  return batches.map((b, i) => {
    const broodingShare = base + (i < extra ? 1 : 0);
    return {
      broodingShare,
      ownDeaths: b.ownDeaths,
      deaths: broodingShare + b.ownDeaths,
      startingBirds: b.chicksPlaced + broodingShare,
      alive: Math.max(0, b.chicksPlaced - b.ownDeaths),
    };
  });
}
