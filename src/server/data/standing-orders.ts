import { and, asc, eq, gte, inArray, isNotNull, lte, ne } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { batches, customers, orderItems, orders, packagingDays, products, seasons, slaughterDays, standingOrderItems, standingOrders } from "@/db/schema";
import { addDays, isIsoDate, mondayOf, todayInLondon } from "@/lib/dates";
import { isWholeBird } from "@/lib/packaging";
import { planInputError, planSeason } from "@/lib/planner";
import { type Frequency, FREQUENCIES, dueWeeksIn, isDueInWeek, isFinished } from "@/lib/standing-orders";
import type { Actor } from "../permissions";
import { NotFoundError, ValidationError } from "./errors";
import { type OrderItemInput, checkItems, getPackagingDayForEdit } from "./packaging";
import { resolveFarmScope } from "./scope";
import { seasonPlanInput } from "./seasons";

export type StandingOrder = typeof standingOrders.$inferSelect;

export type StandingOrderInput = {
  customerId: string;
  frequency: Frequency;
  startDate: string;
  endDate?: string | null;
  reference?: string | null;
  notes?: string | null;
  items: OrderItemInput[];
};

function checkPlan(input: Omit<StandingOrderInput, "customerId" | "items">) {
  if (!FREQUENCIES.includes(input.frequency)) throw new ValidationError("Choose how often the order is wanted.");
  if (!isIsoDate(input.startDate)) throw new ValidationError(input.frequency === "once" ? "Enter the date it is wanted." : "Enter the first week it is wanted.");
  const endDate = input.frequency === "once" ? null : input.endDate || null;
  if (endDate && (!isIsoDate(endDate) || endDate < input.startDate)) throw new ValidationError("The last week can't be before the first.");
  return { frequency: input.frequency, startDate: input.startDate, endDate, reference: input.reference?.trim().slice(0, 60) || null, notes: input.notes?.trim().slice(0, 2000) || null };
}

async function farmCustomer(db: Db, farmId: string, customerId: string) {
  const [customer] = await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.farmId, farmId)));
  if (!customer || customer.archivedAt) throw new ValidationError("Choose a customer.");
  return customer;
}

async function loadPlan(db: Db, actor: Actor, planId: string, action?: string) {
  const [plan] = await db.select().from(standingOrders).where(eq(standingOrders.id, planId));
  if (!plan) throw new NotFoundError("Order not found.");
  // Farm users are pinned to their farm, so another farm's plan reads as not found.
  const scoped = await resolveFarmScope(db, actor, actor.role.startsWith("zmmc") ? plan.farmId : undefined, { entity: "standing_order", entityId: planId, action });
  if (scoped !== plan.farmId) throw new NotFoundError("Order not found.");
  return plan;
}

export type SeasonWeeks = {
  season: { id: string; name: string } | null;
  /** True when the season plan has been saved, so its slaughter weeks are known. */
  planned: boolean;
  /** Mondays of the season's slaughter weeks from this week on, in order. */
  weeks: string[];
};

/**
 * The slaughter weeks of the farm's season: the active season, or else the next season being
 * planned. Weeks come from the saved season plan, plus any batch's target slaughter week and any
 * slaughter or packaging day actually set up (so a week added outside the plan still shows).
 */
export async function seasonWeeksFor(db: Db, farmId: string): Promise<SeasonWeeks> {
  const rows = await db.select().from(seasons).where(eq(seasons.farmId, farmId));
  const thisMonday = mondayOf(todayInLondon());
  const season =
    rows.find((s) => s.status === "active") ??
    rows.filter((s) => s.status === "planning").sort((a, b) => a.year - b.year).find((s) => s.year >= Number(thisMonday.slice(0, 4))) ??
    null;
  if (!season) return { season: null, planned: false, weeks: [] };
  const weeks = new Set<string>();
  const input = seasonPlanInput(season);
  if (input.saved && !planInputError(input)) for (const d of planSeason(input).deliveries) for (const w of d.slaughterWeeks) weeks.add(w);
  const [batchWeeks, slaughter, packing] = await Promise.all([
    db.select({ week: batches.targetSlaughterWeek }).from(batches).where(eq(batches.seasonId, season.id)),
    db.select({ date: slaughterDays.date }).from(slaughterDays).where(eq(slaughterDays.seasonId, season.id)),
    db.select({ date: packagingDays.date }).from(packagingDays).where(eq(packagingDays.seasonId, season.id)),
  ]);
  for (const b of batchWeeks) if (b.week) weeks.add(mondayOf(b.week));
  for (const d of [...slaughter, ...packing]) weeks.add(mondayOf(d.date));
  return {
    season: { id: season.id, name: season.name },
    planned: input.saved,
    weeks: [...weeks].filter((w) => w >= thisMonday).sort(),
  };
}

export async function getSeasonWeeks(db: Db, actor: Actor, farmId?: string): Promise<SeasonWeeks> {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "season" });
  return seasonWeeksFor(db, scoped);
}

/** Customers' planned orders with what they want and the next weeks they are due. */
export async function listStandingOrders(db: Db, actor: Actor, opts: { farmId?: string; customerId?: string; includeFinished?: boolean } = {}) {
  const scoped = await resolveFarmScope(db, actor, opts.farmId, { entity: "standing_order" });
  const rows = await db
    .select({ plan: standingOrders, customerName: customers.name })
    .from(standingOrders)
    .innerJoin(customers, eq(customers.id, standingOrders.customerId))
    .where(and(eq(standingOrders.farmId, scoped), opts.customerId ? eq(standingOrders.customerId, opts.customerId) : undefined))
    .orderBy(asc(customers.name), asc(standingOrders.startDate));
  const items = rows.length
    ? await db
        .select({ item: standingOrderItems, productName: products.name, kind: products.kind })
        .from(standingOrderItems)
        .innerJoin(products, eq(products.id, standingOrderItems.productId))
        .where(inArray(standingOrderItems.standingOrderId, rows.map((r) => r.plan.id)))
    : [];
  const today = todayInLondon();
  const { weeks } = await seasonWeeksFor(db, scoped);
  return rows
    .map((r) => ({
      ...r,
      items: items.filter((i) => i.item.standingOrderId === r.plan.id).map((i) => ({ ...i.item, productName: i.productName, kind: i.kind })),
      finished: isFinished(r.plan, today),
      nextWeeks: dueWeeksIn(r.plan, weeks, 3),
    }))
    .filter((r) => opts.includeFinished || !r.finished);
}

export async function getStandingOrder(db: Db, actor: Actor, planId: string) {
  const plan = await loadPlan(db, actor, planId);
  const [customer] = await db.select({ id: customers.id, name: customers.name }).from(customers).where(eq(customers.id, plan.customerId));
  const items = await db.select().from(standingOrderItems).where(eq(standingOrderItems.standingOrderId, plan.id));
  const made = await db
    .select({ orderId: orders.id, status: orders.status, dayId: packagingDays.id, date: packagingDays.date })
    .from(orders)
    .innerJoin(packagingDays, eq(packagingDays.id, orders.packagingDayId))
    .where(eq(orders.standingOrderId, plan.id))
    .orderBy(asc(packagingDays.date));
  const today = todayInLondon();
  const { weeks } = await seasonWeeksFor(db, plan.farmId);
  return { plan, customer, items, made, finished: isFinished(plan, today), nextWeeks: dueWeeksIn(plan, weeks, 6) };
}

export async function createStandingOrder(db: Db, actor: Actor, input: StandingOrderInput & { farmId?: string }): Promise<StandingOrder> {
  const farmId = await resolveFarmScope(db, actor, input.farmId, { entity: "standing_order", action: "farm_data.create" });
  const values = checkPlan(input);
  const customer = await farmCustomer(db, farmId, input.customerId);
  const items = await checkItems(db, farmId, input.items);
  const [plan] = await db.insert(standingOrders).values({ ...values, farmId, customerId: customer.id, createdBy: actor.userId }).returning();
  await db.insert(standingOrderItems).values(items.map((i) => ({ farmId, standingOrderId: plan.id, productId: i.productId, requestedBirds: i.requestedBirds, requestedGrams: i.requestedGrams })));
  return plan;
}

/** Change a plan. Orders already made from it are not changed: edit those on their packaging day. */
export async function updateStandingOrder(db: Db, actor: Actor, input: Omit<StandingOrderInput, "customerId"> & { standingOrderId: string }) {
  const plan = await loadPlan(db, actor, input.standingOrderId, "farm_data.update");
  const values = checkPlan(input);
  const items = await checkItems(db, plan.farmId, input.items);
  await db.update(standingOrders).set({ ...values, updatedAt: new Date(), updatedBy: actor.userId }).where(eq(standingOrders.id, plan.id));
  await db.delete(standingOrderItems).where(eq(standingOrderItems.standingOrderId, plan.id));
  await db
    .insert(standingOrderItems)
    .values(items.map((i) => ({ farmId: plan.farmId, standingOrderId: plan.id, productId: i.productId, requestedBirds: i.requestedBirds, requestedGrams: i.requestedGrams })));
}

/** Stop a plan (or start it again). Orders already made stay. */
export async function setStandingOrderStopped(db: Db, actor: Actor, input: { standingOrderId: string; stopped: boolean }) {
  const plan = await loadPlan(db, actor, input.standingOrderId, "farm_data.update");
  await db
    .update(standingOrders)
    .set({ stoppedAt: input.stopped ? (plan.stoppedAt ?? new Date()) : null, updatedAt: new Date(), updatedBy: actor.userId })
    .where(eq(standingOrders.id, plan.id));
}

/** Plans due in the week of `date` for a farm, with their items. Customers archived since are left out. */
async function plansDueInWeek(db: Db, farmId: string, date: string) {
  const rows = await db
    .select({ plan: standingOrders, customerName: customers.name, archivedAt: customers.archivedAt })
    .from(standingOrders)
    .innerJoin(customers, eq(customers.id, standingOrders.customerId))
    .where(eq(standingOrders.farmId, farmId));
  const due = rows.filter((r) => !r.archivedAt && isDueInWeek(r.plan, date));
  const items = due.length
    ? await db.select().from(standingOrderItems).where(inArray(standingOrderItems.standingOrderId, due.map((d) => d.plan.id)))
    : [];
  return due.map((d) => ({ ...d, items: items.filter((i) => i.standingOrderId === d.plan.id) }));
}

/** Plans already made into an order in the week of `date` (a cancelled one counts: that week stays cancelled). */
async function plansMadeInWeek(db: Db, farmId: string, date: string) {
  const monday = mondayOf(date);
  const rows = await db
    .select({ planId: orders.standingOrderId })
    .from(orders)
    .innerJoin(packagingDays, eq(packagingDays.id, orders.packagingDayId))
    .where(and(eq(orders.farmId, farmId), isNotNull(orders.standingOrderId), gte(packagingDays.date, monday), lte(packagingDays.date, addDays(monday, 6))));
  return new Set(rows.map((r) => r.planId!));
}

/** How many planned orders are due on this packaging day's week but not yet on it. */
export async function plannedOrdersWaiting(db: Db, farmId: string, date: string) {
  const [due, made] = await Promise.all([plansDueInWeek(db, farmId, date), plansMadeInWeek(db, farmId, date)]);
  return due.filter((d) => !made.has(d.plan.id)).length;
}

/**
 * Put the planned orders due this week on the packaging day. Each plan makes one order a week,
 * however many packaging days there are, so running this again adds only plans not yet made.
 */
export async function addPlannedOrders(db: Db, actor: Actor, packagingDayId: string) {
  const { day } = await getPackagingDayForEdit(db, actor, packagingDayId);
  const [due, made] = await Promise.all([plansDueInWeek(db, day.farmId, day.date), plansMadeInWeek(db, day.farmId, day.date)]);
  let added = 0;
  for (const d of due) {
    if (made.has(d.plan.id) || d.items.length === 0) continue;
    const [order] = await db
      .insert(orders)
      .values({ farmId: day.farmId, packagingDayId: day.id, customerId: d.plan.customerId, standingOrderId: d.plan.id, reference: d.plan.reference, notes: d.plan.notes, createdBy: actor.userId })
      .returning();
    await db.insert(orderItems).values(
      d.items.map((i) => ({ farmId: day.farmId, orderId: order.id, productId: i.productId, requestedBirds: i.requestedBirds, requestedGrams: i.requestedGrams, createdBy: actor.userId })),
    );
    added++;
  }
  return { added };
}

export type WeekDemand = {
  monday: string;
  packagingDays: { id: string; date: string }[];
  rows: { customerName: string; planId: string | null; orderId: string | null; frequency: Frequency | null; packed: number; loose: number; extras: string[] }[];
  packed: number;
  loose: number;
};

/**
 * Birds on order for the coming weeks, to plan slaughter: orders already on packaging days,
 * plus planned orders not yet made into orders.
 */
export async function comingWeeks(db: Db, actor: Actor, opts: { farmId?: string; weeks?: number } = {}): Promise<{ season: SeasonWeeks; weeks: WeekDemand[] }> {
  const farmId = await resolveFarmScope(db, actor, opts.farmId, { entity: "standing_order" });
  const season = await seasonWeeksFor(db, farmId);
  const mondays = season.weeks.slice(0, opts.weeks ?? 6);
  if (mondays.length === 0) return { season, weeks: [] };
  const first = mondays[0];
  const last = addDays(mondays.at(-1)!, 6);
  const farmProducts = await db.select({ id: products.id, name: products.name, kind: products.kind }).from(products).where(eq(products.farmId, farmId));
  const product = new Map(farmProducts.map((p) => [p.id, p]));
  const days = await db
    .select({ id: packagingDays.id, date: packagingDays.date })
    .from(packagingDays)
    .where(and(eq(packagingDays.farmId, farmId), gte(packagingDays.date, first), lte(packagingDays.date, last)))
    .orderBy(asc(packagingDays.date));
  const existing = days.length
    ? await db
        .select({ order: orders, customerName: customers.name, date: packagingDays.date, frequency: standingOrders.frequency })
        .from(orders)
        .innerJoin(customers, eq(customers.id, orders.customerId))
        .innerJoin(packagingDays, eq(packagingDays.id, orders.packagingDayId))
        .leftJoin(standingOrders, eq(standingOrders.id, orders.standingOrderId))
        .where(and(inArray(orders.packagingDayId, days.map((d) => d.id)), ne(orders.status, "cancelled")))
    : [];
  const existingItems = existing.length ? await db.select().from(orderItems).where(inArray(orderItems.orderId, existing.map((e) => e.order.id))) : [];
  const plans = await db
    .select({ plan: standingOrders, customerName: customers.name, archivedAt: customers.archivedAt })
    .from(standingOrders)
    .innerJoin(customers, eq(customers.id, standingOrders.customerId))
    .where(eq(standingOrders.farmId, farmId));
  const planItems = plans.length ? await db.select().from(standingOrderItems).where(inArray(standingOrderItems.standingOrderId, plans.map((p) => p.plan.id))) : [];
  // Plans already made into an order (even one since cancelled) in a week are not counted again.
  const madeAll = days.length
    ? await db
        .select({ planId: orders.standingOrderId, date: packagingDays.date })
        .from(orders)
        .innerJoin(packagingDays, eq(packagingDays.id, orders.packagingDayId))
        .where(and(inArray(orders.packagingDayId, days.map((d) => d.id)), isNotNull(orders.standingOrderId)))
    : [];

  const tally = (items: { productId: string; requestedBirds: number | null }[]) => {
    let packed = 0;
    let loose = 0;
    const extras: string[] = [];
    for (const i of items) {
      const p = product.get(i.productId);
      if (!p) continue;
      if (p.kind === "whole_packed") packed += i.requestedBirds ?? 0;
      else if (p.kind === "whole_loose") loose += i.requestedBirds ?? 0;
      else if (!isWholeBird(p.kind)) extras.push(p.name);
    }
    return { packed, loose, extras };
  };

  const weeks: WeekDemand[] = [];
  for (const monday of mondays) {
    const sunday = addDays(monday, 6);
    const inWeek = (d: string) => d >= monday && d <= sunday;
    const made = new Set(madeAll.filter((m) => inWeek(m.date)).map((m) => m.planId));
    const rows: WeekDemand["rows"] = [
      ...existing
        .filter((e) => inWeek(e.date))
        .map((e) => ({ customerName: e.customerName, planId: e.order.standingOrderId, orderId: e.order.id, frequency: e.frequency, ...tally(existingItems.filter((i) => i.orderId === e.order.id)) })),
      ...plans
        .filter((p) => !p.archivedAt && !made.has(p.plan.id) && isDueInWeek(p.plan, monday))
        .map((p) => ({ customerName: p.customerName, planId: p.plan.id, orderId: null, frequency: p.plan.frequency, ...tally(planItems.filter((i) => i.standingOrderId === p.plan.id)) })),
    ].sort((a, b) => a.customerName.localeCompare(b.customerName));
    weeks.push({
      monday,
      packagingDays: days.filter((d) => inWeek(d.date)),
      rows,
      packed: rows.reduce((s, r) => s + r.packed, 0),
      loose: rows.reduce((s, r) => s + r.loose, 0),
    });
  }
  return { season, weeks };
}
