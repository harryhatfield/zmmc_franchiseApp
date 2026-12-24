import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { batches, customers, deliveryChecks, farms, orders, packagingDays, packagingWeights, products, users, vanLoadOrders, vanLoads } from "@/db/schema";
import { NOT_DELIVERED_REASONS, VAN_LIMIT_C, type VanDay, type VanEvent, orderPlace } from "@/lib/van";
import type { Actor } from "../permissions";
import { NotFoundError, ValidationError } from "./errors";
import { editPackagingDay, viewPackagingDay } from "./packaging";

/** What the driver's phone shows for a packaging day. No prices. */
export async function getVanDay(db: Db, actor: Actor & { name?: string | null; email?: string }, dayId: string, farmId?: string): Promise<VanDay> {
  const { day } = await viewPackagingDay(db, actor, dayId, farmId);
  const [farm] = await db.select({ name: farms.name, phone: farms.contactPhone }).from(farms).where(eq(farms.id, day.farmId));
  const [batch] = day.batchId ? await db.select({ code: batches.code }).from(batches).where(eq(batches.id, day.batchId)) : [];
  const orderRows = await db
    .select({
      id: orders.id,
      status: orders.status,
      customer: customers.name,
      addressLine1: customers.addressLine1,
      addressLine2: customers.addressLine2,
      town: customers.town,
      postcode: customers.postcode,
      phone: customers.phone,
      email: customers.email,
      birds: sql<number>`count(${packagingWeights.id}) filter (where ${products.kind} <> 'extra')::int`,
      grams: sql<number>`coalesce(sum(${packagingWeights.weightGrams}), 0)::int`,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .leftJoin(packagingWeights, and(eq(packagingWeights.orderId, orders.id), eq(packagingWeights.isCurrent, true)))
    .leftJoin(products, eq(products.id, packagingWeights.productId))
    .where(and(eq(orders.packagingDayId, day.id), ne(orders.status, "cancelled")))
    .groupBy(orders.id, customers.id)
    .orderBy(asc(customers.name), asc(orders.createdAt));
  const { loads, checks, loaded } = await vanRecords(db, [day.id]);
  return {
    id: day.id,
    date: day.date,
    batch: batch?.code ?? null,
    farmName: farm.name,
    farmPhone: farm.phone,
    driver: actor.name?.trim() || actor.email || "You",
    orders: orderRows.map((o) => {
      // Once it is on a van it is what left, even if a weight is corrected later.
      const left = loaded.filter((l) => l.row.orderId === o.id).at(-1)?.row;
      return {
        id: o.id,
        customer: o.customer,
        address: [o.addressLine1, o.addressLine2, o.town, o.postcode].filter((x): x is string => Boolean(x?.trim())),
        phone: o.phone,
        receiptTo: o.email,
        birds: left?.birds ?? o.birds,
        grams: left?.grams ?? o.grams,
        packed: (o.status === "packed" || o.status === "invoiced") && o.grams > 0,
      };
    }),
    loads: loads.map(({ row, who }) => ({ id: row.id, at: row.loadedAt.toISOString(), driver: who, mine: row.createdBy === actor.userId, birdC: row.birdTemperatureC, vanC: row.vanTemperatureC, orderIds: loaded.filter((l) => l.row.loadId === row.id).map((l) => l.row.orderId) })),
    checks: checks.map(({ row }) => ({ id: row.id, at: row.checkedAt.toISOString(), loadId: row.loadId, orderId: row.orderId, outcome: row.outcome, vanC: row.vanTemperatureC, birdC: row.birdTemperatureC, receivedBy: row.receivedBy, reason: row.reason })),
  };
}

/** Everything recorded by van drivers for these packaging days, oldest first. */
export async function vanRecords(db: Db, packagingDayIds: string[]) {
  if (!packagingDayIds.length) return { loads: [], loaded: [], checks: [] };
  const who = sql<string>`coalesce(${users.name}, ${users.email})`;
  const loads = await db
    .select({ row: vanLoads, who })
    .from(vanLoads)
    .innerJoin(users, eq(users.id, vanLoads.createdBy))
    .where(and(inArray(vanLoads.packagingDayId, packagingDayIds), eq(vanLoads.isCurrent, true)))
    .orderBy(asc(vanLoads.loadedAt));
  const ids = loads.map((l) => l.row.id);
  if (!ids.length) return { loads, loaded: [], checks: [] };
  const [loaded, checks] = await Promise.all([
    db
      .select({ row: vanLoadOrders, customer: customers.name })
      .from(vanLoadOrders)
      .innerJoin(vanLoads, eq(vanLoads.id, vanLoadOrders.loadId))
      .innerJoin(orders, eq(orders.id, vanLoadOrders.orderId))
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(and(inArray(vanLoadOrders.loadId, ids), eq(vanLoadOrders.isCurrent, true)))
      .orderBy(asc(vanLoads.loadedAt), asc(customers.name)),
    db
      .select({ row: deliveryChecks, who, customer: customers.name })
      .from(deliveryChecks)
      .innerJoin(users, eq(users.id, deliveryChecks.createdBy))
      .innerJoin(orders, eq(orders.id, deliveryChecks.orderId))
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(and(inArray(deliveryChecks.loadId, ids), eq(deliveryChecks.isCurrent, true)))
      .orderBy(asc(deliveryChecks.checkedAt)),
  ]);
  return { loads, loaded, checks };
}

/**
 * Saves the driver's steps, in the order they were made. Ids come from the phone, so a resend is
 * stored once. One bad step does not stop the rest: it comes back as a problem to show. `delivered`
 * are the deliveries saved for the first time, for the customer's receipt.
 */
export async function recordVanEvents(db: Db, actor: Actor, input: { packagingDayId: string; events: VanEvent[] }) {
  const { day } = await editPackagingDay(db, actor, input.packagingDayId, actor.farmId ?? undefined);
  const stored: string[] = [];
  const delivered: string[] = [];
  const problems: { id: string; error: string }[] = [];
  for (const event of input.events) {
    try {
      const isNew = event.type === "load" ? await saveLoad(db, actor, day, event) : await saveCheck(db, actor, day, event);
      stored.push(event.id);
      if (isNew && event.type === "deliver") delivered.push(event.id);
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      problems.push({ id: event.id, error: error.message });
    }
  }
  return { stored, problems, delivered };
}

function eventTime(at: string): Date {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) throw new ValidationError("The time could not be read.");
  if (d.getTime() - Date.now() > 5 * 60_000 || Date.now() - d.getTime() > 36 * 3600_000) throw new ValidationError("The time is out. Check this phone's clock.");
  return d;
}

function temperature(value: number): number {
  if (!Number.isFinite(value) || value < -30 || value > 60) throw new ValidationError("Check the temperature.");
  return Math.round(value * 10) / 10;
}

type DayRow = typeof packagingDays.$inferSelect;

async function saveLoad(db: Db, actor: Actor, day: DayRow, e: Extract<VanEvent, { type: "load" }>): Promise<boolean> {
  const bird = temperature(e.birdC);
  const van = temperature(e.vanC);
  const at = eventTime(e.at);
  const orderIds = [...new Set(e.orderIds)];
  if (bird > VAN_LIMIT_C && orderIds.length) throw new ValidationError(`The bird was above ${VAN_LIMIT_C} °C, so the van cannot leave.`);
  if (bird <= VAN_LIMIT_C && !orderIds.length) throw new ValidationError("Tick the orders on the van.");
  const state = await getVanDay(db, actor, day.id, day.farmId);
  const mine = orderIds.map((id) => {
    const order = state.orders.find((o) => o.id === id);
    if (!order) throw new ValidationError("That order is not on this packaging day.");
    const place = orderPlace(state, id);
    // Already saved by an earlier try, even if the van has since delivered it.
    const again = state.loads.some((l) => l.id === e.id && l.orderIds.includes(id));
    if (!again && !order.packed) throw new ValidationError(`${order.customer} is not marked packed.`);
    if (!again && place.at !== "farm") throw new ValidationError(place.at === "van" ? `${order.customer} is already on ${place.load!.driver}'s van.` : `${order.customer} has already been delivered.`);
    return order;
  });
  const row = { farmId: day.farmId, createdBy: actor.userId };
  const added = await db.insert(vanLoads).values({ ...row, id: e.id, packagingDayId: day.id, loadedAt: at, birdTemperatureC: bird, vanTemperatureC: van }).onConflictDoNothing({ target: vanLoads.id }).returning({ id: vanLoads.id });
  if (mine.length) {
    // An order brought back and loaded again takes its weight now, not when it first left.
    const now = await currentWeights(db, orderIds);
    await db
      .insert(vanLoadOrders)
      .values(mine.map((o) => ({ ...row, id: `${e.id}:${o.id}`, loadId: e.id, orderId: o.id, birds: now.get(o.id)?.birds ?? o.birds, grams: now.get(o.id)?.grams ?? o.grams })))
      .onConflictDoNothing({ target: vanLoadOrders.id });
  }
  return added.length > 0;
}

async function currentWeights(db: Db, orderIds: string[]) {
  const rows = await db
    .select({ orderId: packagingWeights.orderId, birds: sql<number>`count(*) filter (where ${products.kind} <> 'extra')::int`, grams: sql<number>`sum(${packagingWeights.weightGrams})::int` })
    .from(packagingWeights)
    .innerJoin(products, eq(products.id, packagingWeights.productId))
    .where(and(inArray(packagingWeights.orderId, orderIds), eq(packagingWeights.isCurrent, true)))
    .groupBy(packagingWeights.orderId);
  return new Map(rows.map((r) => [r.orderId, r]));
}

async function saveCheck(db: Db, actor: Actor, day: DayRow, e: Exclude<VanEvent, { type: "load" }>): Promise<boolean> {
  const [saved] = await db.select({ createdBy: deliveryChecks.createdBy }).from(deliveryChecks).where(eq(deliveryChecks.id, e.id));
  if (saved) return false;
  const at = eventTime(e.at);
  const [load] = await db
    .select({ load: vanLoads })
    .from(vanLoads)
    .innerJoin(vanLoadOrders, and(eq(vanLoadOrders.loadId, vanLoads.id), eq(vanLoadOrders.orderId, e.orderId)))
    .where(and(eq(vanLoads.id, e.loadId), eq(vanLoads.packagingDayId, day.id)));
  if (!load) throw new ValidationError("That order was not on this van.");
  const [ended] = await db
    .select({ outcome: deliveryChecks.outcome })
    .from(deliveryChecks)
    .where(and(eq(deliveryChecks.loadId, e.loadId), eq(deliveryChecks.orderId, e.orderId), ne(deliveryChecks.outcome, "held"), eq(deliveryChecks.isCurrent, true)));
  if (ended) throw new ValidationError(ended.outcome === "delivered" ? "This order has already been delivered." : "This order has already been brought back.");
  const row = { id: e.id, farmId: day.farmId, loadId: e.loadId, orderId: e.orderId, checkedAt: at, createdBy: actor.userId };
  const save = async (values: Partial<typeof deliveryChecks.$inferInsert> & { outcome: "delivered" | "held" | "not_delivered" }) => {
    const added = await db.insert(deliveryChecks).values({ ...row, ...values }).onConflictDoNothing({ target: deliveryChecks.id }).returning({ id: deliveryChecks.id });
    return added.length > 0;
  };
  if (e.type === "bring_back") {
    if (!NOT_DELIVERED_REASONS.includes(e.reason)) throw new ValidationError("Choose why they were not delivered.");
    return save({ outcome: "not_delivered", reason: e.reason });
  }
  const vanTemperatureC = temperature(e.vanC);
  const birdTemperatureC = e.birdC === null ? null : temperature(e.birdC);
  if (e.type === "hold") {
    if (birdTemperatureC === null || birdTemperatureC <= VAN_LIMIT_C) throw new ValidationError("Check the bird's temperature.");
    return save({ outcome: "held", vanTemperatureC, birdTemperatureC });
  }
  const held = await db.select({ id: deliveryChecks.id }).from(deliveryChecks).where(and(eq(deliveryChecks.loadId, e.loadId), eq(deliveryChecks.orderId, e.orderId), eq(deliveryChecks.outcome, "held"), eq(deliveryChecks.isCurrent, true))).limit(1);
  if (held.length && birdTemperatureC === null) throw new ValidationError("A bird was too warm here. Probe a bird before handing over.");
  const receivedBy = e.receivedBy.trim().slice(0, 120);
  if (!receivedBy) throw new ValidationError("Enter the customer's name.");
  if (birdTemperatureC === null && vanTemperatureC > VAN_LIMIT_C) throw new ValidationError(`The van was above ${VAN_LIMIT_C} °C. Probe a bird before handing over.`);
  if (birdTemperatureC !== null && birdTemperatureC > VAN_LIMIT_C) throw new ValidationError(`The bird was above ${VAN_LIMIT_C} °C, so it cannot be handed over.`);
  return save({ outcome: "delivered", vanTemperatureC, birdTemperatureC, receivedBy });
}

/** One delivery with what its receipt says. */
export async function getDeliveryReceipt(db: Db, actor: Actor, checkId: string, farmId?: string) {
  const [found] = await db
    .select({ check: deliveryChecks, load: vanLoads, item: vanLoadOrders, driver: sql<string>`coalesce(${users.name}, ${users.email})`, customer: customers.name, receiptTo: customers.email, reference: orders.reference, farmEmail: farms.contactEmail, farmName: farms.name })
    .from(deliveryChecks)
    .innerJoin(vanLoads, eq(vanLoads.id, deliveryChecks.loadId))
    .innerJoin(vanLoadOrders, and(eq(vanLoadOrders.loadId, deliveryChecks.loadId), eq(vanLoadOrders.orderId, deliveryChecks.orderId)))
    .innerJoin(users, eq(users.id, deliveryChecks.createdBy))
    .innerJoin(orders, eq(orders.id, deliveryChecks.orderId))
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .innerJoin(farms, eq(farms.id, deliveryChecks.farmId))
    .where(and(eq(deliveryChecks.id, checkId), eq(deliveryChecks.outcome, "delivered")));
  if (!found) throw new NotFoundError("Delivery not found.");
  const { day } = await viewPackagingDay(db, actor, found.load.packagingDayId, farmId);
  const [batch] = day.batchId ? await db.select({ code: batches.code }).from(batches).where(eq(batches.id, day.batchId)) : [];
  return { ...found, day, batch: batch?.code ?? null };
}
