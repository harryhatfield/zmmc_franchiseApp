const TZ = "Europe/London";

/** DD/MM/YYYY in Europe/London. */
export function formatDate(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

/** "Tue 26/01/2027" in Europe/London. */
export function formatDateWithDay(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short" }).format(date);
  return `${day} ${formatDate(date)}`;
}

/** Whole number with thousands separators. */
export function formatCount(n: number): string {
  return new Intl.NumberFormat("en-GB").format(n);
}

/** Percentage with one decimal place, e.g. "1.8%". */
export function formatPercent(part: number, whole: number): string {
  if (whole <= 0) return "0.0%";
  return `${((part / whole) * 100).toFixed(1)}%`;
}

/** Integer pence to GBP, for display only. */
export function formatPence(pence: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}

/** Integer grams to kg with up to two decimals, for display only. */
export function formatGrams(grams: number): string {
  return `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(grams / 1000)} kg`;
}

export const ROLE_LABELS = {
  zmmc_admin: "ZMMC admin",
  zmmc_ops: "ZMMC operations",
  farm_owner: "Farm owner",
  farm_staff: "Farm staff",
} as const;
