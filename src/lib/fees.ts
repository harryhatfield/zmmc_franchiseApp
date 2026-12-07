/**
 * Franchise fee rates, in basis points (1 bp = 0.01%, so 600 = 6%).
 *
 * Network defaults: 6% Management Service Fee (MSF) and 1% Marketing Levy.
 * Each farm stores its own rates (farms.msf_rate_bps, farms.marketing_levy_bps),
 * defaulting to these, so a farm can be changed later without a code change.
 *
 * Both apply to the farm's total revenue: every invoice dated in the period (Harry, 07/12/2026).
 * Chicken is zero-rated for VAT, so revenue has no VAT in it.
 */
export const DEFAULT_FEE_RATES = {
  msfRateBps: 600,
  marketingLevyBps: 100,
} as const;

/** 600 -> "6%", 125 -> "1.25%". Display only. */
export function formatBps(bps: number): string {
  return `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(bps / 100)}%`;
}

export type FeeRates = { feeModel: "msf" | "set_fee"; msfRateBps: number; marketingLevyBps: number };
export type Fees = { revenuePence: number; msfPence: number; levyPence: number; totalPence: number };

/** A percentage of pence, rounded to the nearest penny (half up). */
export function bpsOf(pence: number, bps: number): number {
  return Math.round((pence * bps) / 10_000);
}

/**
 * Fees on a period's revenue. Each fee is rounded once, on the period total.
 * A set fee farm pays by separate agreement instead of the MSF and the Marketing Levy
 * (Harry, 07/12/2026), so nothing is worked out here for it.
 */
export function feesOn(revenuePence: number, rates: FeeRates): Fees {
  const msf = rates.feeModel === "msf";
  const msfPence = msf ? bpsOf(revenuePence, rates.msfRateBps) : 0;
  const levyPence = msf ? bpsOf(revenuePence, rates.marketingLevyBps) : 0;
  return { revenuePence, msfPence, levyPence, totalPence: msfPence + levyPence };
}

export function addFees(list: readonly Fees[]): Fees {
  return list.reduce(
    (a, f) => ({ revenuePence: a.revenuePence + f.revenuePence, msfPence: a.msfPence + f.msfPence, levyPence: a.levyPence + f.levyPence, totalPence: a.totalPence + f.totalPence }),
    { revenuePence: 0, msfPence: 0, levyPence: 0, totalPence: 0 },
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2027-03" -> "March 2027". */
export function monthLabel(month: string): string {
  return `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** "2026-12" plus 1 is "2027-01"; negative counts go back. */
export function addMonths(month: string, n: number): string {
  const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/** The month before "2027-01" is "2026-12". */
export function previousMonth(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export type DatedRates = FeeRates & { effectiveFrom: string };

/**
 * The rates for a month ("2027-03"): the latest dated change on or before it,
 * or the starting rates before any change.
 */
export function ratesFor(month: string, starting: FeeRates, changes: readonly DatedRates[]): FeeRates {
  let found: FeeRates = starting;
  for (const c of [...changes].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))) {
    if (c.effectiveFrom.slice(0, 7) <= month) found = c;
  }
  return { feeModel: found.feeModel, msfRateBps: found.msfRateBps, marketingLevyBps: found.marketingLevyBps };
}

export const sameRates = (a: FeeRates, b: FeeRates) =>
  a.feeModel === b.feeModel && (a.feeModel === "set_fee" || (a.msfRateBps === b.msfRateBps && a.marketingLevyBps === b.marketingLevyBps));

/** "6" or "1.25" (per cent) to basis points; up to two decimals, 0 to 100. */
export function parsePercent(input: string): number | { error: string } {
  const t = input.trim().replace(/%$/, "").trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return { error: "Enter a percentage, for example 6 or 1.5." };
  const bps = Math.round(Number(t) * 100);
  if (bps > 10_000) return { error: "A percentage cannot be over 100." };
  return bps;
}

/** "6% + 1%" or "Set fee". */
export function describeRates(r: FeeRates): string {
  return r.feeModel === "msf" ? `MSF ${formatBps(r.msfRateBps)} · levy ${formatBps(r.marketingLevyBps)}` : "Set fee, by agreement";
}

/** Days to pay a fee statement. */
export const FEE_TERMS_DAYS = 30;

/**
 * A month's statement is dated the 1st of the next month. One made later than the 7th of that
 * month (for example after an invoice was added to a past month) is dated the day it was made.
 * Due 30 days after the statement date.
 */
export function statementDates(month: string, madeOn: string): { statementDate: string; dueDate: string } {
  const first = `${addMonths(month, 1)}-01`;
  const statementDate = madeOn > `${addMonths(month, 1)}-07` ? madeOn : first;
  const due = new Date(`${statementDate}T00:00:00Z`);
  due.setUTCDate(due.getUTCDate() + FEE_TERMS_DAYS);
  return { statementDate, dueDate: due.toISOString().slice(0, 10) };
}

export const statementNumber = (n: number) => `FS${String(n).padStart(5, "0")}`;

export type StatementStatus = "paid" | "due" | "overdue";
export function statementStatus(s: { paidOn: string | null; dueDate: string }, today: string): StatementStatus {
  if (s.paidOn) return "paid";
  return s.dueDate < today ? "overdue" : "due";
}

/** VAT on ZMMC's fees: the UK standard rate, in basis points. Each statement keeps the rate it was made at. */
export const FEE_VAT_BPS = 2000;

/** VAT on the MSF and levy together (rounded to the penny), and the total the farm pays. */
export function withVat(fees: Pick<Fees, "msfPence" | "levyPence">, vatRateBps: number = FEE_VAT_BPS) {
  const net = fees.msfPence + fees.levyPence;
  const vatPence = bpsOf(net, vatRateBps);
  return { netPence: net, vatRateBps, vatPence, grossPence: net + vatPence };
}
