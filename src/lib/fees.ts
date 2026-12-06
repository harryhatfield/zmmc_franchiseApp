/**
 * Franchise fee rates, in basis points (1 bp = 0.01%, so 600 = 6%).
 *
 * Network defaults: 6% Management Service Fee (MSF) and 1% Marketing Levy.
 * Each farm stores its own rates (farms.msf_rate_bps, farms.marketing_levy_bps),
 * defaulting to these, so a farm can be changed later without a code change.
 *
 * The fee calculation itself (which figure the percentages apply to) is built
 * with fee statements in a later phase.
 */
export const DEFAULT_FEE_RATES = {
  msfRateBps: 600,
  marketingLevyBps: 100,
} as const;

/** 600 -> "6%", 125 -> "1.25%". Display only. */
export function formatBps(bps: number): string {
  return `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(bps / 100)}%`;
}
