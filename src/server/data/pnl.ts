import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { broods, costStandards, farmCosts, invoices, networkSettings, orders, packagingDays, seasons, slaughterBirds, slaughterDays, users } from "@/db/schema";
import type { CostCategory } from "@/db/schema/enums";
import { DEFAULT_MORTALITY_ALERT_BPS } from "@/lib/mortality";
import { type Fees, addFees, feesOn } from "@/lib/fees";
import { COST_BASIS, COST_CATEGORIES, budgetPence } from "@/lib/pnl";
import { type Actor, canManageNetworkSettings, canViewFinancials } from "../permissions";
import { ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { farmRatesIn } from "./fees";
import { resolveFarmScope } from "./scope";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------------------
// Cost standards: ZMMC's budget cost per bird, network-wide.
// ---------------------------------------------------------------------------

export type CostStandards = Record<CostCategory, number>;

/** The standard cost per bird for each category, in hundredths of a penny (0 when not set). */
export async function getCostStandards(db: Db): Promise<CostStandards & { updatedAt: Date | null }> {
  const rows = await db.select().from(costStandards);
  const out = Object.fromEntries(COST_CATEGORIES.map((c) => [c, 0])) as CostStandards;
  let updatedAt: Date | null = null;
  for (const r of rows) {
    out[r.category] = r.centipencePerBird;
    if (!updatedAt || r.updatedAt > updatedAt) updatedAt = r.updatedAt;
  }
  return { ...out, updatedAt };
}

/** Set the standard costs. zmmc_admin only. */
export async function setCostStandards(db: Db, actor: Actor, values: Partial<CostStandards>) {
  if (!canManageNetworkSettings(actor)) throw new ForbiddenError("Only a ZMMC admin can change the standard costs.");
  for (const c of COST_CATEGORIES) {
    const v = values[c];
    if (v === undefined) continue;
    if (!Number.isInteger(v) || v < 0 || v > 10_000_000) throw new ValidationError("Enter each standard cost as pounds per bird, up to £1,000.");
    await db
      .insert(costStandards)
      .values({ category: c, centipencePerBird: v, updatedBy: actor.userId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: costStandards.category, set: { centipencePerBird: v, updatedBy: actor.userId, updatedAt: new Date() } });
  }
  return getCostStandards(db);
}

/** Set the network mortality alert threshold (basis points, 700 = 7%). zmmc_admin only. */
export async function setMortalityAlertBps(db: Db, actor: Actor, bps: number) {
  if (!canManageNetworkSettings(actor)) throw new ForbiddenError("Only a ZMMC admin can change the mortality alert.");
  if (!Number.isInteger(bps) || bps < 1 || bps > 5000) throw new ValidationError("Enter the alert as a percentage from 0.01 to 50.");
  await db
    .insert(networkSettings)
    .values({ id: true, mortalityAlertBps: bps, updatedBy: actor.userId, updatedAt: new Date() })
    .onConflictDoUpdate({ target: networkSettings.id, set: { mortalityAlertBps: bps, updatedBy: actor.userId, updatedAt: new Date() } });
  return bps;
}

/** Network settings for the admin settings page, with who changed them last. */
export async function getNetworkSettings(db: Db) {
  const [row] = await db
    .select({ mortalityAlertBps: networkSettings.mortalityAlertBps, updatedAt: networkSettings.updatedAt, updatedBy: sql<string | null>`coalesce(${users.name}, ${users.email})` })
    .from(networkSettings)
    .leftJoin(users, eq(users.id, networkSettings.updatedBy))
    .limit(1);
  return row ?? { mortalityAlertBps: DEFAULT_MORTALITY_ALERT_BPS, updatedAt: null, updatedBy: null };
}

// ---------------------------------------------------------------------------
// Farm costs.
// ---------------------------------------------------------------------------

/** The farm, scoped and audited, for money: owner and ZMMC only. */
async function scopeForMoney(db: Db, actor: Actor, farmId: string | undefined, entity: string, action?: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity, action });
  if (!canViewFinancials(actor, scoped)) throw new ForbiddenError("Only the farm owner can see the P&L.");
  return scoped;
}

async function seasonOfFarm(db: Db, farmId: string, seasonId: string) {
  const [season] = await db.select().from(seasons).where(and(eq(seasons.id, seasonId), eq(seasons.farmId, farmId)));
  if (!season) throw new NotFoundError("Season not found.");
  return season;
}

export type CostInput = { date: string; category: CostCategory; amountPence: number; supplier?: string | null; description?: string | null };

function checkCost(input: CostInput) {
  if (!DATE.test(input.date) || Number.isNaN(Date.parse(input.date))) throw new ValidationError("Enter the date of the cost.");
  if (!COST_CATEGORIES.includes(input.category)) throw new ValidationError("Choose what the cost was for.");
  if (!Number.isInteger(input.amountPence) || input.amountPence < 1 || input.amountPence > 100_000_000) throw new ValidationError("Enter an amount between £0.01 and £1,000,000.");
  const supplier = input.supplier?.trim() || null;
  const description = input.description?.trim() || null;
  if (supplier && supplier.length > 120) throw new ValidationError("Keep the supplier to 120 characters.");
  if (description && description.length > 500) throw new ValidationError("Keep the description to 500 characters.");
  return { date: input.date, category: input.category, amountPence: input.amountPence, supplier, description };
}

/** Record a cost against a season. Owner and ZMMC; not in a closed season. */
export async function addCost(db: Db, actor: Actor, input: CostInput & { farmId?: string; seasonId: string }) {
  const farmId = await scopeForMoney(db, actor, input.farmId, "farm_cost", "farm_data.update");
  const season = await seasonOfFarm(db, farmId, input.seasonId);
  if (season.status === "closed") throw new ValidationError("This season is closed: costs can no longer be added.");
  const values = checkCost(input);
  const [row] = await db.insert(farmCosts).values({ farmId, seasonId: season.id, ...values, createdBy: actor.userId }).returning();
  return row;
}

async function costForChange(db: Db, actor: Actor, costId: string) {
  const [cost] = await db.select().from(farmCosts).where(eq(farmCosts.id, costId));
  if (!cost || cost.removedAt) throw new NotFoundError("Cost not found.");
  await scopeForMoney(db, actor, cost.farmId, "farm_cost", "farm_data.update");
  const season = await seasonOfFarm(db, cost.farmId, cost.seasonId);
  if (season.status === "closed") throw new ValidationError("This season is closed: its costs can no longer be changed.");
  return cost;
}

/** Change a cost. Owner and ZMMC; not in a closed season. */
export async function updateCost(db: Db, actor: Actor, costId: string, input: CostInput) {
  await costForChange(db, actor, costId);
  const values = checkCost(input);
  const [row] = await db.update(farmCosts).set({ ...values, updatedAt: new Date(), updatedBy: actor.userId }).where(eq(farmCosts.id, costId)).returning();
  return row;
}

/** Remove a cost entered by mistake. The row is kept, marked removed. */
export async function removeCost(db: Db, actor: Actor, costId: string) {
  await costForChange(db, actor, costId);
  await db.update(farmCosts).set({ removedAt: new Date(), removedBy: actor.userId }).where(eq(farmCosts.id, costId));
}

/** One cost, for its edit page. */
export async function getCost(db: Db, actor: Actor, costId: string) {
  const [cost] = await db.select().from(farmCosts).where(eq(farmCosts.id, costId));
  if (!cost || cost.removedAt) throw new NotFoundError("Cost not found.");
  await scopeForMoney(db, actor, cost.farmId, "farm_cost");
  return cost;
}

// ---------------------------------------------------------------------------
// The P&L: a season, month by month.
// ---------------------------------------------------------------------------

export type CostLine = { actual: number; budget: number };
export type PnlMonth = {
  month: string;
  revenuePence: number;
  invoices: number;
  chicksPlaced: number;
  birdsSlaughtered: number;
  costs: Record<CostCategory, CostLine>;
  costsTotal: CostLine;
  /** ZMMC's Management Service Fee and Marketing Levy, before VAT (farms reclaim the VAT). */
  fees: Fees;
  /** Revenue less actual costs and fees. */
  profitPence: number;
  /** Revenue less budget costs and fees. */
  budgetProfitPence: number;
};

const emptyCosts = () => Object.fromEntries(COST_CATEGORIES.map((c) => [c, { actual: 0, budget: 0 }])) as Record<CostCategory, CostLine>;
const monthOf = (d: unknown) => sql<string>`to_char(${d}, 'YYYY-MM')`;

/**
 * A farm's P&L for a season (the current one by default): revenue from the season's invoices,
 * costs entered by the farm against ZMMC's standard costs (the budget), ZMMC fees, and profit,
 * by month and in total, with per bird figures. Owner and ZMMC only.
 */
export async function farmPnl(db: Db, actor: Actor, opts: { farmId?: string; seasonId?: string } = {}) {
  const farmId = await scopeForMoney(db, actor, opts.farmId, "pnl");
  const seasonList = await db.select().from(seasons).where(eq(seasons.farmId, farmId)).orderBy(desc(seasons.year), desc(seasons.createdAt));
  if (!seasonList.length) return { season: null, seasons: [], months: [], total: null, perBird: null, standards: await getCostStandards(db), costs: [] };
  const season = opts.seasonId
    ? (seasonList.find((s) => s.id === opts.seasonId) ?? (() => { throw new NotFoundError("Season not found."); })())
    : (seasonList.find((s) => s.status === "active") ?? seasonList[0]);

  const [revenue, placed, slaughtered, costRows, standards, ratesIn] = await Promise.all([
    db
      .select({ month: monthOf(invoices.invoiceDate), pence: sql<number>`sum(${invoices.totalPence})::int`, n: sql<number>`count(*)::int` })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .innerJoin(packagingDays, eq(packagingDays.id, orders.packagingDayId))
      .where(and(eq(invoices.farmId, farmId), eq(packagingDays.seasonId, season.id)))
      .groupBy(sql`1`),
    db
      .select({ month: monthOf(broods.arrivalDate), n: sql<number>`sum(${broods.chicksDelivered})::int` })
      .from(broods)
      .where(and(eq(broods.farmId, farmId), eq(broods.seasonId, season.id)))
      .groupBy(sql`1`),
    db
      .select({ month: monthOf(slaughterDays.date), n: sql<number>`count(*)::int` })
      .from(slaughterBirds)
      .innerJoin(slaughterDays, eq(slaughterDays.id, slaughterBirds.slaughterDayId))
      .where(and(eq(slaughterDays.farmId, farmId), eq(slaughterDays.seasonId, season.id), eq(slaughterBirds.isCurrent, true)))
      .groupBy(sql`1`),
    db
      .select({
        id: farmCosts.id,
        date: farmCosts.date,
        category: farmCosts.category,
        amountPence: farmCosts.amountPence,
        supplier: farmCosts.supplier,
        description: farmCosts.description,
        createdBy: sql<string>`coalesce(${users.name}, ${users.email})`,
      })
      .from(farmCosts)
      .innerJoin(users, eq(users.id, farmCosts.createdBy))
      .where(and(eq(farmCosts.farmId, farmId), eq(farmCosts.seasonId, season.id), isNull(farmCosts.removedAt)))
      .orderBy(asc(farmCosts.date), asc(farmCosts.createdAt)),
    getCostStandards(db),
    farmRatesIn(db, farmId),
  ]);

  const byMonth = new Map<string, PnlMonth>();
  const get = (month: string) => {
    let m = byMonth.get(month);
    if (!m) {
      m = { month, revenuePence: 0, invoices: 0, chicksPlaced: 0, birdsSlaughtered: 0, costs: emptyCosts(), costsTotal: { actual: 0, budget: 0 }, fees: feesOn(0, ratesIn(month)), profitPence: 0, budgetProfitPence: 0 };
      byMonth.set(month, m);
    }
    return m;
  };
  for (const r of revenue) Object.assign(get(r.month), { revenuePence: Number(r.pence), invoices: Number(r.n) });
  for (const r of placed) get(r.month).chicksPlaced = Number(r.n);
  for (const r of slaughtered) get(r.month).birdsSlaughtered = Number(r.n);
  for (const c of costRows) get(c.date.slice(0, 7)).costs[c.category].actual += c.amountPence;

  const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  for (const m of months) {
    for (const c of COST_CATEGORIES) {
      const birds = COST_BASIS[c] === "placed" ? m.chicksPlaced : m.birdsSlaughtered;
      m.costs[c].budget = budgetPence(standards[c], birds);
      m.costsTotal.actual += m.costs[c].actual;
      m.costsTotal.budget += m.costs[c].budget;
    }
    m.fees = feesOn(m.revenuePence, ratesIn(m.month));
    m.profitPence = m.revenuePence - m.costsTotal.actual - m.fees.totalPence;
    m.budgetProfitPence = m.revenuePence - m.costsTotal.budget - m.fees.totalPence;
  }

  const total = {
    revenuePence: months.reduce((n, m) => n + m.revenuePence, 0),
    invoices: months.reduce((n, m) => n + m.invoices, 0),
    chicksPlaced: months.reduce((n, m) => n + m.chicksPlaced, 0),
    birdsSlaughtered: months.reduce((n, m) => n + m.birdsSlaughtered, 0),
    costs: emptyCosts(),
    costsTotal: { actual: 0, budget: 0 },
    fees: addFees(months.map((m) => m.fees)),
    profitPence: months.reduce((n, m) => n + m.profitPence, 0),
    budgetProfitPence: months.reduce((n, m) => n + m.budgetProfitPence, 0),
  };
  for (const m of months) {
    for (const c of COST_CATEGORIES) {
      total.costs[c].actual += m.costs[c].actual;
      total.costs[c].budget += m.costs[c].budget;
    }
    total.costsTotal.actual += m.costsTotal.actual;
    total.costsTotal.budget += m.costsTotal.budget;
  }
  const per = (pence: number) => (total.birdsSlaughtered ? Math.round(pence / total.birdsSlaughtered) : null);
  const perBird = {
    revenue: per(total.revenuePence),
    costs: per(total.costsTotal.actual),
    profit: per(total.profitPence),
  };
  return { season, seasons: seasonList.map((s) => ({ id: s.id, name: s.name, status: s.status })), months, total, perBird, standards, costs: costRows };
}

export type FarmPnl = Awaited<ReturnType<typeof farmPnl>>;
