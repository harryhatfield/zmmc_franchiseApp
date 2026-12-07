import { and, asc, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { batches, broods, farms, mortalityEntries, seasons } from "@/db/schema";
import { addDays, todayInLondon } from "@/lib/dates";
import { slaughterDate, splitEvenly, targetSlaughterWeekFor } from "@/lib/flock";
import { isOverMortalityThreshold, mortalityBps } from "@/lib/mortality";
import { planInputError, planSeason } from "@/lib/planner";
import { type Actor, canAccessAdminPanel } from "../permissions";
import { ForbiddenError } from "./errors";
import { getMortalityAlertBps } from "./mortality";
import { seasonPlanInput } from "./seasons";
import { comingWeeks } from "./standing-orders";

/** Where a week's expected birds come from: batches on the farm, broods not yet split, or the season plan. */
export type BirdSource = "batches" | "brooding" | "plan";

export type FarmWeek = {
  farmId: string;
  farmName: string;
  /** The farm's slaughter day that week. */
  slaughterDate: string;
  expected: number;
  source: BirdSource;
  /** Batch codes slaughtered that week, when known. */
  batchCodes: string[];
  ordered: number;
  packed: number;
  loose: number;
  customers: number;
  /** expected - ordered (negative when more is ordered than expected). */
  toSell: number;
};

/** toSell adds up only farms with birds left; over adds up farms with more ordered than expected. */
export type NetworkWeek = { monday: string; farms: FarmWeek[]; expected: number; ordered: number; toSell: number; over: number };

export type FarmMortality = {
  farmId: string;
  farmName: string;
  seasonName: string | null;
  chicks: number;
  deaths: number;
  deathsLast7Days: number;
  bps: number;
  overThreshold: boolean;
  alive: number;
  broodsBrooding: number;
  batchesOnPasture: number;
};

/**
 * The ZMMC dashboard: each farm's coming slaughter weeks with birds expected, ordered and still
 * to sell, and season mortality per farm. ZMMC only; each farm read is audited (through the
 * per-farm order weeks).
 */
export async function networkDashboard(db: Db, actor: Actor, opts: { weeks?: number; today?: string } = {}) {
  if (!canAccessAdminPanel(actor)) throw new ForbiddenError();
  const today = opts.today ?? todayInLondon();
  const threshold = await getMortalityAlertBps(db);
  const farmRows = await db.select().from(farms).where(ne(farms.status, "archived")).orderBy(asc(farms.name));

  const weekMap = new Map<string, FarmWeek[]>();
  const mortality: FarmMortality[] = [];

  for (const farm of farmRows) {
    const { season, weeks } = await comingWeeks(db, actor, { farmId: farm.id, weeks: opts.weeks ?? 8 });
    const seasonRow = season.season ? (await db.select().from(seasons).where(eq(seasons.id, season.season.id)))[0] : null;

    // Flock for the season: broods, batches and current deaths.
    const broodRows = seasonRow ? await db.select().from(broods).where(eq(broods.seasonId, seasonRow.id)) : [];
    const batchRows = seasonRow ? await db.select().from(batches).where(eq(batches.seasonId, seasonRow.id)) : [];
    const deathRows = broodRows.length
      ? await db
          .select({ broodId: mortalityEntries.broodId, batchId: mortalityEntries.batchId, date: mortalityEntries.date, count: mortalityEntries.count })
          .from(mortalityEntries)
          .where(and(inArray(mortalityEntries.broodId, broodRows.map((b) => b.id)), eq(mortalityEntries.isCurrent, true)))
      : [];
    const deathsFor = (pred: (d: (typeof deathRows)[number]) => boolean) => deathRows.filter(pred).reduce((s, d) => s + d.count, 0);
    const batchAlive = (b: (typeof batchRows)[number]) => Math.max(0, b.chicksPlaced - deathsFor((d) => d.batchId === b.id));
    const broodAlive = (b: (typeof broodRows)[number]) => Math.max(0, b.chicksDelivered - deathsFor((d) => d.broodId === b.id && d.batchId === null));

    // Expected birds per slaughter week.
    const fromBatches = new Map<string, { birds: number; codes: string[] }>();
    for (const b of batchRows) {
      if (!b.targetSlaughterWeek || b.stage === "closed") continue;
      const e = fromBatches.get(b.targetSlaughterWeek) ?? { birds: 0, codes: [] };
      e.birds += batchAlive(b);
      e.codes.push(b.code);
      fromBatches.set(b.targetSlaughterWeek, e);
    }
    const input = seasonRow ? seasonPlanInput(seasonRow) : null;
    const growOut = input?.growOutWeeks ?? [9, 10];
    const fromBroods = new Map<string, number>();
    for (const b of broodRows.filter((x) => x.status === "brooding")) {
      splitEvenly(broodAlive(b), growOut.length).forEach((birds, i) => {
        const monday = targetSlaughterWeekFor(b.arrivalDate, growOut[i]);
        fromBroods.set(monday, (fromBroods.get(monday) ?? 0) + birds);
      });
    }
    const fromPlan = new Map<string, number>();
    if (input?.saved && !planInputError(input)) {
      const plan = planSeason(input);
      for (const d of plan.deliveries) d.slaughterWeeks.forEach((w, i) => fromPlan.set(w, (fromPlan.get(w) ?? 0) + (plan.birdsPerBatch[i] ?? 0)));
    }

    for (const w of weeks) {
      const actual = fromBatches.get(w.monday);
      const brooding = fromBroods.get(w.monday);
      const [expected, source]: [number, BirdSource] = actual
        ? [actual.birds, "batches"]
        : brooding !== undefined
          ? [brooding, "brooding"]
          : [fromPlan.get(w.monday) ?? 0, "plan"];
      const ordered = w.packed + w.loose;
      const row: FarmWeek = {
        farmId: farm.id,
        farmName: farm.name,
        slaughterDate: slaughterDate(w.monday, farm.slaughterWeekday),
        expected,
        source,
        batchCodes: actual?.codes ?? [],
        ordered,
        packed: w.packed,
        loose: w.loose,
        customers: new Set(w.rows.map((r) => r.customerName)).size,
        toSell: expected - ordered,
      };
      weekMap.set(w.monday, [...(weekMap.get(w.monday) ?? []), row]);
    }

    const chicks = broodRows.reduce((s, b) => s + b.chicksDelivered, 0);
    const deaths = deathsFor(() => true);
    mortality.push({
      farmId: farm.id,
      farmName: farm.name,
      seasonName: seasonRow?.name ?? null,
      chicks,
      deaths,
      deathsLast7Days: deathsFor((d) => d.date > addDays(today, -7)),
      bps: mortalityBps(deaths, chicks),
      overThreshold: isOverMortalityThreshold(deaths, chicks, threshold),
      alive:
        broodRows.filter((b) => b.status === "brooding").reduce((s, b) => s + broodAlive(b), 0) +
        batchRows.filter((b) => b.stage === "pasture" || b.stage === "brooder").reduce((s, b) => s + batchAlive(b), 0),
      broodsBrooding: broodRows.filter((b) => b.status === "brooding").length,
      batchesOnPasture: batchRows.filter((b) => b.stage === "pasture").length,
    });
  }

  const weeks: NetworkWeek[] = [...weekMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, opts.weeks ?? 8)
    .map(([monday, rows]) => ({
      monday,
      farms: rows,
      expected: rows.reduce((s, r) => s + r.expected, 0),
      ordered: rows.reduce((s, r) => s + r.ordered, 0),
      toSell: rows.reduce((s, r) => s + Math.max(0, r.toSell), 0),
      over: rows.reduce((s, r) => s + Math.max(0, -r.toSell), 0),
    }));

  const totals = {
    farms: farmRows.length,
    activeFarms: farmRows.filter((f) => f.status === "active").length,
    chicks: mortality.reduce((s, m) => s + m.chicks, 0),
    deaths: mortality.reduce((s, m) => s + m.deaths, 0),
    alive: mortality.reduce((s, m) => s + m.alive, 0),
  };
  return { weeks, mortality, totals: { ...totals, bps: mortalityBps(totals.deaths, totals.chicks) }, thresholdBps: threshold };
}
