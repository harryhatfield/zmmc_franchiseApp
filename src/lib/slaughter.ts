/**
 * Slaughter day and cold chain rules. Pure functions, unit tested in slaughter.test.ts.
 *
 * Fridge: a reading every 60 minutes until it is at 4 °C or below, then monitored for any rise.
 * A reading above 4 °C after that is an alert.
 */

export const UNFIT_REASON_LABELS = {
  bruising: "Bruising",
  skin_damage: "Skin damage or tear",
  abscess_infection: "Abscess or infection",
  ascites: "Ascites (fluid)",
  broken_bone: "Broken bone",
  overscald: "Overscald",
  dead_on_arrival: "Dead before slaughter",
  other: "Other",
} as const;

export type UnfitReason = keyof typeof UNFIT_REASON_LABELS;
export const UNFIT_REASONS = Object.keys(UNFIT_REASON_LABELS) as UnfitReason[];

export const FRIDGE_LIMIT_C = 4;
export const COOLING_READING_MINUTES = 60;

/** A temperature typed in °C ("3.4", "-1", "3,4") to one decimal place, or an error. */
export function parseTemperature(input: string): { celsius: number } | { error: string } {
  const text = input.trim().replace(",", ".").replace(/\s*°?c$/i, "");
  if (!/^-?\d{1,2}(\.\d)?$/.test(text)) return { error: "Enter the temperature in °C with up to one decimal place, for example 3.4." };
  const celsius = Math.round(Number(text) * 10) / 10;
  if (celsius < -30 || celsius > 60) return { error: "That temperature is outside what a fridge can read. Check the number." };
  return { celsius };
}

export function formatCelsius(c: number): string {
  return `${c.toFixed(1)} °C`;
}

type Reading = { id: string; readAt: Date | string; temperatureC: number };

export type FridgeStatus = {
  phase: "not_started" | "cooling" | "monitoring";
  /** While cooling: when the next hourly reading is due. */
  nextDueAt: Date | null;
  /** When the fridge first read at or below the limit. */
  belowLimitAt: Date | null;
  /** Readings above the limit after it had got down to it: each is an alert. */
  alertIds: string[];
  latest: Reading | null;
};

const time = (d: Date | string) => (typeof d === "string" ? new Date(d) : d).getTime();

export function fridgeStatus(readings: readonly Reading[]): FridgeStatus {
  const sorted = [...readings].sort((a, b) => time(a.readAt) - time(b.readAt));
  const latest = sorted.at(-1) ?? null;
  if (!latest) return { phase: "not_started", nextDueAt: null, belowLimitAt: null, alertIds: [], latest: null };
  const firstBelow = sorted.find((r) => r.temperatureC <= FRIDGE_LIMIT_C);
  if (!firstBelow) {
    return { phase: "cooling", nextDueAt: new Date(time(latest.readAt) + COOLING_READING_MINUTES * 60_000), belowLimitAt: null, alertIds: [], latest };
  }
  const alertIds = sorted.filter((r) => time(r.readAt) > time(firstBelow.readAt) && r.temperatureC > FRIDGE_LIMIT_C).map((r) => r.id);
  return { phase: "monitoring", nextDueAt: null, belowLimitAt: new Date(time(firstBelow.readAt)), alertIds, latest };
}

/** Would this new reading be an alert, given the readings already taken? */
export function isAlertReading(existing: readonly Reading[], reading: Reading): boolean {
  return fridgeStatus([...existing, reading]).alertIds.includes(reading.id);
}

type Bird = { slaughteredAt: Date | string; fit: boolean; unfitReason: UnfitReason | null };

export type SlaughterSummary = {
  total: number;
  fit: number;
  unfit: number;
  byReason: { reason: UnfitReason; count: number }[];
  firstAt: Date | null;
  lastAt: Date | null;
  minutes: number | null;
};

export function slaughterSummary(birds: readonly Bird[]): SlaughterSummary {
  const times = birds.map((b) => time(b.slaughteredAt)).sort((a, b) => a - b);
  const unfit = birds.filter((b) => !b.fit);
  const counts = new Map<UnfitReason, number>();
  for (const b of unfit) if (b.unfitReason) counts.set(b.unfitReason, (counts.get(b.unfitReason) ?? 0) + 1);
  const firstAt = times.length ? new Date(times[0]) : null;
  const lastAt = times.length ? new Date(times.at(-1)!) : null;
  return {
    total: birds.length,
    fit: birds.length - unfit.length,
    unfit: unfit.length,
    byReason: UNFIT_REASONS.filter((r) => counts.has(r)).map((reason) => ({ reason, count: counts.get(reason)! })),
    firstAt,
    lastAt,
    minutes: firstAt && lastAt ? Math.round((lastAt.getTime() - firstAt.getTime()) / 60_000) : null,
  };
}

/** "2 h 05 min" or "45 min". */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}
