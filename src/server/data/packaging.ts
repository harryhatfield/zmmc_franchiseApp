import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import {
  batches,
  customerPrices,
  customers,
  farms,
  invoiceLines,
  invoices,
  orderItems,
  orders,
  packagingDays,
  packagingWeights,
  products,
  seasons,
  slaughterDays,
  users,
} from "@/db/schema";
import { isIsoDate } from "@/lib/dates";
import {
  type InvoiceLineDraft,
  type ProductKind,
  WEIGHT_LIMITS,
  type XeroInvoice,
  buildInvoiceLines,
  dueDate,
  isWholeBird,
  weightStats,
} from "@/lib/packaging";
import { type Actor, canViewFinancials, canViewSeason, isZmmcRole } from "../permissions";
import { ForbiddenError, NotFoundError, ValidationError, isUniqueViolation } from "./errors";
import { invoiceSettingsMissing, listProducts } from "./sales";
import { resolveFarmScope } from "./scope";
import { slaughterDayFigures } from "./slaughter";
import { getSeasonForRecords } from "./seasons";

export type PackagingDay = typeof packagingDays.$inferSelect;
export type Order = typeof orders.$inferSelect;

function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}

/** Packaging days the actor can see (staff: current season only), newest first. */
export async function listPackagingDays(db: Db, actor: Actor, farmId?: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "packaging_day" });
  const rows = await db
    .select({
      day: packagingDays,
      seasonName: seasons.name,
      seasonStatus: seasons.status,
      batchCode: batches.code,
      orders: sql<number>`(select count(*) from ${orders} o where o.packaging_day_id = ${packagingDays.id} and o.status <> 'cancelled')::int`,
      birds: sql<number>`(select count(*) from ${packagingWeights} w join ${products} p on p.id = w.product_id
        where w.packaging_day_id = ${packagingDays.id} and w.is_current and p.kind <> 'extra')::int`,
    })
    .from(packagingDays)
    .innerJoin(seasons, eq(seasons.id, packagingDays.seasonId))
    .leftJoin(batches, eq(batches.id, packagingDays.batchId))
    .where(and(eq(packagingDays.farmId, scoped), actor.role === "farm_staff" ? eq(seasons.status, "active") : undefined))
    .orderBy(desc(packagingDays.date));
  return rows;
}

export async function createPackagingDay(
  db: Db,
  actor: Actor,
  input: { seasonId: string; date: string; batchId?: string | null; slaughterDayId?: string | null; notes?: string | null },
): Promise<PackagingDay> {
  const season = await getSeasonForRecords(db, actor, input.seasonId, { entity: "packaging_day", action: "farm_data.create" });
  if (!isIsoDate(input.date)) throw new ValidationError("Enter the packaging date.");
  let batchId = input.batchId || null;
  if (input.slaughterDayId) {
    const [sd] = await db.select().from(slaughterDays).where(eq(slaughterDays.id, input.slaughterDayId));
    if (!sd || sd.seasonId !== season.id) throw new ValidationError("Choose a slaughter day from this season.");
    if (sd.date > input.date) throw new ValidationError("The packaging day can't be before the slaughter day.");
    // The birds come from the slaughter day's batch.
    batchId ??= sd.batchId;
  }
  if (batchId) {
    const [batch] = await db.select({ seasonId: batches.seasonId }).from(batches).where(eq(batches.id, batchId));
    if (!batch || batch.seasonId !== season.id) throw new ValidationError("Choose a batch from this season.");
  }
  try {
    const [row] = await db
      .insert(packagingDays)
      .values({
        farmId: season.farmId,
        seasonId: season.id,
        date: input.date,
        batchId,
        slaughterDayId: input.slaughterDayId || null,
        notes: input.notes?.trim() || null,
        createdBy: actor.userId,
      })
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("There is already a packaging day on that date.");
    throw error;
  }
}

async function loadDay(db: Db, dayId: string) {
  const [row] = await db
    .select({ day: packagingDays, season: seasons })
    .from(packagingDays)
    .innerJoin(seasons, eq(seasons.id, packagingDays.seasonId))
    .where(eq(packagingDays.id, dayId));
  if (!row) throw new NotFoundError("Packaging day not found.");
  return row;
}

/** Read access to a day: farm scope, and staff only in the current season. */
export async function viewPackagingDay(db: Db, actor: Actor, dayId: string, farmId?: string) {
  const row = await loadDay(db, dayId);
  // Farm users are scoped to their own farm, so another farm's day reads as not found.
  const requested = isZmmcRole(actor.role) ? (farmId ?? row.day.farmId) : farmId;
  const scoped = await resolveFarmScope(db, actor, requested, { entity: "packaging_day", entityId: dayId });
  if (scoped !== row.day.farmId || !canViewSeason(actor, row.season)) throw new NotFoundError("Packaging day not found.");
  return row;
}

/** Write access to a day: also refuses closed seasons. */
export async function editPackagingDay(db: Db, actor: Actor, dayId: string, farmId?: string) {
  const row = await viewPackagingDay(db, actor, dayId, farmId);
  await getSeasonForRecords(db, actor, row.season.id, { entity: "packaging_day", entityId: dayId, action: "farm_data.update" });
  return row;
}

type ProductSummary = { productId: string; name: string; kind: ProductKind; count: number; totalGrams: number; averageGrams: number; minGrams: number; maxGrams: number };

function summarise(weights: { productId: string; weightGrams: number }[], productList: { id: string; name: string; kind: ProductKind; sortOrder: number }[]) {
  const summaries: ProductSummary[] = [];
  for (const p of productList) {
    const list = weights.filter((w) => w.productId === p.id).map((w) => w.weightGrams);
    if (list.length) summaries.push({ productId: p.id, name: p.name, kind: p.kind, ...weightStats(list) });
  }
  const birdWeights = weights.filter((w) => productList.find((p) => p.id === w.productId && isWholeBird(p.kind))).map((w) => w.weightGrams);
  return { byProduct: summaries, birds: weightStats(birdWeights) };
}

/** A packaging day with its orders, what each asked for and what has been weighed, and the day's figures. */
export async function getPackagingDay(db: Db, actor: Actor, dayId: string, farmId?: string) {
  const { day, season } = await viewPackagingDay(db, actor, dayId, farmId);
  const productList = await listProducts(db, actor, { farmId: day.farmId, includeInactive: true });
  const [batch] = day.batchId ? await db.select().from(batches).where(eq(batches.id, day.batchId)) : [null];
  const [slaughterDay] = day.slaughterDayId ? await db.select().from(slaughterDays).where(eq(slaughterDays.id, day.slaughterDayId)) : [null];
  const slaughter = slaughterDay ? { day: slaughterDay, figures: await slaughterDayFigures(db, slaughterDay.id) } : null;
  const orderRows = await db
    .select({ order: orders, customerName: customers.name, invoiceNumber: invoices.number, invoiceTotal: invoices.totalPence, exportedAt: invoices.exportedAt })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .leftJoin(invoices, eq(invoices.orderId, orders.id))
    .where(eq(orders.packagingDayId, day.id))
    .orderBy(asc(customers.name));
  const items = orderRows.length
    ? await db.select().from(orderItems).where(inArray(orderItems.orderId, orderRows.map((o) => o.order.id)))
    : [];
  const weights = await db
    .select({ orderId: packagingWeights.orderId, productId: packagingWeights.productId, weightGrams: packagingWeights.weightGrams })
    .from(packagingWeights)
    .where(and(eq(packagingWeights.packagingDayId, day.id), eq(packagingWeights.isCurrent, true)));

  const money = canViewFinancials(actor, day.farmId);
  const active = weights.filter((w) => orderRows.find((o) => o.order.id === w.orderId && o.order.status !== "cancelled"));
  return {
    day,
    season,
    batch,
    slaughter,
    products: productList,
    orders: orderRows.map((o) => ({
      ...o,
      invoiceTotal: money ? o.invoiceTotal : null,
      items: items.filter((i) => i.orderId === o.order.id),
      ...summarise(weights.filter((w) => w.orderId === o.order.id), productList),
    })),
    summary: summarise(active, productList),
  };
}

export type OrderItemInput = { productId: string; requestedBirds?: number | null; requestedGrams?: number | null };

export async function checkItems(db: Db, farmId: string, items: OrderItemInput[]) {
  const farmProducts = await db.select().from(products).where(eq(products.farmId, farmId));
  const clean = items
    .map((i) => {
      const product = farmProducts.find((p) => p.id === i.productId);
      if (!product) throw new NotFoundError("Product not found.");
      const birds = isWholeBird(product.kind) ? (i.requestedBirds ?? null) : null;
      const grams = isWholeBird(product.kind) ? null : (i.requestedGrams ?? null);
      if (birds !== null && (!Number.isInteger(birds) || birds < 0 || birds > 100_000)) throw new ValidationError("Enter a whole number of birds.");
      if (grams !== null && (!Number.isInteger(grams) || grams < 0 || grams > 100_000_000)) throw new ValidationError("Enter a sensible weight.");
      return { productId: product.id, requestedBirds: birds, requestedGrams: grams, kind: product.kind, // An extra is on the order once ticked, even with no rough weight.
      wanted: isWholeBird(product.kind) ? (birds ?? 0) > 0 : true };
    })
    .filter((i) => i.wanted);
  if (clean.length === 0) throw new ValidationError("Add at least one item to the order.");
  return clean;
}

export async function createOrder(
  db: Db,
  actor: Actor,
  input: { packagingDayId: string; customerId: string; reference?: string | null; notes?: string | null; items: OrderItemInput[] },
): Promise<Order> {
  const { day } = await editPackagingDay(db, actor, input.packagingDayId);
  const [customer] = await db.select().from(customers).where(and(eq(customers.id, input.customerId), eq(customers.farmId, day.farmId)));
  if (!customer || customer.archivedAt) throw new ValidationError("Choose a customer.");
  const items = await checkItems(db, day.farmId, input.items);
  const [order] = await db
    .insert(orders)
    .values({
      farmId: day.farmId,
      packagingDayId: day.id,
      customerId: customer.id,
      reference: input.reference?.trim().slice(0, 60) || null,
      notes: input.notes?.trim().slice(0, 2000) || null,
      createdBy: actor.userId,
    })
    .returning();
  await db.insert(orderItems).values(
    items.map((i) => ({ farmId: day.farmId, orderId: order.id, productId: i.productId, requestedBirds: i.requestedBirds, requestedGrams: i.requestedGrams, createdBy: actor.userId })),
  );
  return order;
}

async function loadOrder(db: Db, orderId: string) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order) throw new NotFoundError("Order not found.");
  return order;
}

/** An order with its customer, what was asked for, and every weight (removed ones too, for the record). */
export async function getOrder(db: Db, actor: Actor, orderId: string, farmId?: string) {
  const order = await loadOrder(db, orderId);
  const { day, season } = await viewPackagingDay(db, actor, order.packagingDayId, farmId);
  const [customer] = await db.select().from(customers).where(eq(customers.id, order.customerId));
  const productList = await listProducts(db, actor, { farmId: day.farmId, includeInactive: true });
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  const weights = await db
    .select({
      id: packagingWeights.id,
      productId: packagingWeights.productId,
      weightGrams: packagingWeights.weightGrams,
      weighedAt: packagingWeights.weighedAt,
      isCurrent: packagingWeights.isCurrent,
      correctionReason: packagingWeights.correctionReason,
      byName: sql<string>`coalesce(${users.name}, ${users.email})`,
    })
    .from(packagingWeights)
    .innerJoin(users, eq(users.id, packagingWeights.createdBy))
    .where(eq(packagingWeights.orderId, order.id))
    .orderBy(asc(packagingWeights.weighedAt));
  const [invoice] = await db.select().from(invoices).where(eq(invoices.orderId, order.id));
  const lines = invoice && canViewFinancials(actor, day.farmId)
    ? await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoice.id)).orderBy(asc(invoiceLines.sortOrder))
    : [];
  const current = weights.filter((w) => w.isCurrent);
  return {
    order,
    day,
    season,
    customer: { id: customer.id, name: customer.name, addressLine1: customer.addressLine1, addressLine2: customer.addressLine2, town: customer.town, postcode: customer.postcode, phone: customer.phone },
    products: productList,
    items,
    weights,
    invoice: invoice ? { number: invoice.number, totalPence: canViewFinancials(actor, day.farmId) ? invoice.totalPence : null, exportedAt: invoice.exportedAt, lines } : null,
    ...summarise(current, productList),
  };
}

async function editableOrder(db: Db, actor: Actor, orderId: string) {
  const order = await loadOrder(db, orderId);
  const { day } = await editPackagingDay(db, actor, order.packagingDayId);
  if (order.status === "invoiced") throw new ValidationError("This order has been invoiced, so it can no longer be changed.");
  if (order.status === "cancelled") throw new ValidationError("This order was cancelled.");
  return { order, day };
}

export async function updateOrder(
  db: Db,
  actor: Actor,
  input: { orderId: string; reference?: string | null; notes?: string | null; items: OrderItemInput[] },
) {
  const { order, day } = await editableOrder(db, actor, input.orderId);
  const items = await checkItems(db, day.farmId, input.items);
  await db
    .update(orders)
    .set({ reference: input.reference?.trim().slice(0, 60) || null, notes: input.notes?.trim().slice(0, 2000) || null })
    .where(eq(orders.id, order.id));
  await db.delete(orderItems).where(eq(orderItems.orderId, order.id));
  if (items.length) {
    await db.insert(orderItems).values(
      items.map((i) => ({ farmId: day.farmId, orderId: order.id, productId: i.productId, requestedBirds: i.requestedBirds, requestedGrams: i.requestedGrams, createdBy: actor.userId })),
    );
  }
}

/** Mark an order packed (ready to invoice), back to ordered, or cancelled (only if nothing is weighed). */
export async function setOrderStatus(db: Db, actor: Actor, input: { orderId: string; status: "ordered" | "packed" | "cancelled" }): Promise<Order> {
  const { order } = await editableOrder(db, actor, input.orderId);
  if (input.status === "packed") {
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(packagingWeights)
      .where(and(eq(packagingWeights.orderId, order.id), eq(packagingWeights.isCurrent, true)));
    if (Number(n) === 0) throw new ValidationError("Weigh at least one bird before marking the order packed.");
  }
  if (input.status === "cancelled") {
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(packagingWeights)
      .where(and(eq(packagingWeights.orderId, order.id), eq(packagingWeights.isCurrent, true)));
    if (Number(n) > 0) throw new ValidationError("Remove the weights before cancelling this order.");
  }
  await db
    .update(orders)
    .set({
      status: input.status,
      packedAt: input.status === "packed" ? new Date() : null,
      packedBy: input.status === "packed" ? actor.userId : null,
    })
    .where(eq(orders.id, order.id));
  return order;
}

export type WeightEntry = { id: string; productId: string; weightGrams: number; weighedAt: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Save weights from the phone. Ids are made on the phone, so a batch sent twice (after a
 * dropped connection) is stored once. Returns the ids now stored.
 */
export async function recordWeights(db: Db, actor: Actor, input: { orderId: string; entries: WeightEntry[] }): Promise<string[]> {
  if (input.entries.length === 0) return [];
  if (input.entries.length > 500) throw new ValidationError("Too many weights at once.");
  const { order, day } = await editableOrder(db, actor, input.orderId);
  const farmProducts = await db.select().from(products).where(eq(products.farmId, day.farmId));
  const values = input.entries.map((e) => {
    const product = farmProducts.find((p) => p.id === e.productId);
    if (!UUID.test(e.id)) throw new ValidationError("Bad weight id.");
    if (!product) throw new NotFoundError("Product not found.");
    const limits = WEIGHT_LIMITS[isWholeBird(product.kind) ? "bird" : "extra"];
    if (!Number.isInteger(e.weightGrams) || e.weightGrams < limits.min || e.weightGrams > limits.max) {
      throw new ValidationError("A weight is outside the expected range.");
    }
    const weighedAt = new Date(e.weighedAt);
    return {
      id: e.id,
      farmId: day.farmId,
      packagingDayId: day.id,
      orderId: order.id,
      productId: product.id,
      weightGrams: e.weightGrams,
      weighedAt: Number.isNaN(weighedAt.getTime()) ? new Date() : weighedAt,
      createdBy: actor.userId,
    };
  });
  await db.insert(packagingWeights).values(values).onConflictDoNothing({ target: packagingWeights.id });
  // Only ids that belong to this order count as stored (an id clash with another order is refused).
  const stored = await db
    .select({ id: packagingWeights.id })
    .from(packagingWeights)
    .where(and(eq(packagingWeights.orderId, order.id), inArray(packagingWeights.id, values.map((v) => v.id))));
  return stored.map((s) => s.id);
}

/** A weight entered in error: kept in the record, marked not current with who, when and why. */
export async function removeWeight(db: Db, actor: Actor, input: { weightId: string; reason: string }) {
  const [weight] = await db.select().from(packagingWeights).where(eq(packagingWeights.id, input.weightId));
  if (!weight) throw new NotFoundError("Weight not found.");
  await editableOrder(db, actor, weight.orderId);
  const reason = input.reason.trim();
  if (!reason) throw new ValidationError("Say why the weight is being removed.");
  if (!weight.isCurrent) return;
  await db
    .update(packagingWeights)
    .set({ isCurrent: false, correctedBy: actor.userId, correctedAt: new Date(), correctionReason: reason.slice(0, 500) })
    .where(eq(packagingWeights.id, weight.id));
}

/**
 * Invoices for every packed order on the day that has none yet. Each invoice is written in
 * one statement: take the next number, insert the invoice and its lines, mark the order invoiced.
 */
export async function createInvoicesForDay(db: Db, actor: Actor, dayId: string): Promise<{ created: number }> {
  const { day } = await editPackagingDay(db, actor, dayId);
  if (!canViewFinancials(actor, day.farmId)) throw new ForbiddenError("Only the farm owner can create invoices.");
  const [farm] = await db.select().from(farms).where(eq(farms.id, day.farmId));
  const missing = invoiceSettingsMissing(farm);
  if (missing.length) throw new ValidationError(`Set the ${missing.join(" and ")} in the invoice settings first.`);

  const packed = await db
    .select()
    .from(orders)
    .where(and(eq(orders.packagingDayId, day.id), eq(orders.status, "packed")));
  if (packed.length === 0) throw new ValidationError("No packed orders to invoice.");

  const productList = await db.select().from(products).where(eq(products.farmId, day.farmId));
  // Work out every invoice first, so a missing price stops the lot before any number is used.
  const drafts: { order: Order; lines: InvoiceLineDraft[] }[] = [];
  for (const order of packed) {
    const weights = await db
      .select({ productId: packagingWeights.productId, weightGrams: packagingWeights.weightGrams })
      .from(packagingWeights)
      .where(and(eq(packagingWeights.orderId, order.id), eq(packagingWeights.isCurrent, true)));
    const own = await db.select().from(customerPrices).where(eq(customerPrices.customerId, order.customerId));
    try {
      drafts.push({ order, lines: buildInvoiceLines(weights, productList, new Map(own.map((p) => [p.productId, p.pricePencePerKg]))) });
    } catch (error) {
      throw new ValidationError((error as Error).message);
    }
  }

  const due = dueDate(day.date, farm.paymentTermsDays ?? 0);
  let created = 0;
  for (const { order, lines } of drafts) {
    const total = lines.reduce((sum, l) => sum + l.amountPence, 0);
    const lineJson = JSON.stringify(
      lines.map((l) => ({ product_id: l.productId, description: l.description, birds: l.birds, grams: l.grams, price: l.pricePencePerKg, amount: l.amountPence, sort: l.sortOrder })),
    );
    const result = await db.execute(sql`
      with claimed as (
        update ${orders} set status = 'invoiced' where id = ${order.id} and status = 'packed' returning id
      ), num as (
        update ${farms} set next_invoice_number = next_invoice_number + 1
        where id = ${day.farmId} and exists (select 1 from claimed)
        returning next_invoice_number - 1 as n, invoice_prefix as prefix
      ), inv as (
        insert into ${invoices} (farm_id, order_id, number, invoice_date, due_date, total_pence, created_by)
        select ${day.farmId}, ${order.id}, coalesce(prefix, '') || n::text, ${day.date}, ${due}, ${total}, ${actor.userId} from num
        returning id
      ), lines as (
        insert into ${invoiceLines} (farm_id, invoice_id, product_id, description, birds, grams, price_pence_per_kg, amount_pence, sort_order)
        select ${day.farmId}, inv.id, l.product_id, l.description, l.birds, l.grams, l.price, l.amount, l.sort
        from inv, jsonb_to_recordset(${lineJson}::jsonb) as l(product_id uuid, description text, birds int, grams int, price int, amount int, sort int)
        returning 1
      )
      select (select count(*) from inv)::int as made
    `);
    created += Number(rowsOf<{ made: number }>(result)[0]?.made ?? 0);
  }
  return { created };
}

/** Undo an invoice that has not been exported to Xero: the order goes back to packed. */
export async function deleteDraftInvoice(db: Db, actor: Actor, orderId: string) {
  const order = await loadOrder(db, orderId);
  const { day } = await editPackagingDay(db, actor, order.packagingDayId);
  if (!canViewFinancials(actor, day.farmId)) throw new ForbiddenError("Only the farm owner can change invoices.");
  const [invoice] = await db.select().from(invoices).where(eq(invoices.orderId, order.id));
  if (!invoice) throw new NotFoundError("Invoice not found.");
  if (invoice.exportedAt) throw new ValidationError("This invoice has been exported to Xero. Change it in Xero instead.");
  await db.execute(sql`
    with gone_lines as (delete from ${invoiceLines} where invoice_id = ${invoice.id} returning 1),
    gone as (delete from ${invoices} where id = ${invoice.id} and exported_at is null returning id)
    update ${orders} set status = 'packed' where id = ${order.id} and exists (select 1 from gone)
  `);
}

/** The day's invoices in Xero's import format. Marks them exported. */
export async function exportDayToXero(db: Db, actor: Actor, dayId: string, opts: { onlyNew: boolean }) {
  const { day } = await viewPackagingDay(db, actor, dayId);
  if (!canViewFinancials(actor, day.farmId)) throw new ForbiddenError("Only the farm owner can export invoices.");
  const [farm] = await db.select().from(farms).where(eq(farms.id, day.farmId));
  const rows = await db
    .select({ invoice: invoices, customer: customers, reference: orders.reference })
    .from(invoices)
    .innerJoin(orders, eq(orders.id, invoices.orderId))
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(and(eq(orders.packagingDayId, day.id), opts.onlyNew ? sql`${invoices.exportedAt} is null` : undefined))
    .orderBy(asc(invoices.number));
  const ids = rows.map((r) => r.invoice.id);
  const lines = ids.length ? await db.select().from(invoiceLines).where(inArray(invoiceLines.invoiceId, ids)).orderBy(asc(invoiceLines.sortOrder)) : [];
  const list: XeroInvoice[] = rows.map((r) => ({
    contactName: r.customer.xeroContactName ?? r.customer.name,
    email: r.customer.email,
    addressLine1: r.customer.addressLine1,
    addressLine2: r.customer.addressLine2,
    town: r.customer.town,
    postcode: r.customer.postcode,
    number: r.invoice.number,
    reference: r.reference,
    invoiceDate: r.invoice.invoiceDate,
    dueDate: r.invoice.dueDate,
    lines: lines.filter((l) => l.invoiceId === r.invoice.id).map((l) => ({ description: l.description, grams: l.grams, pricePencePerKg: l.pricePencePerKg })),
  }));
  if (ids.length) {
    await db
      .update(invoices)
      .set({ exportedAt: new Date(), exportedBy: actor.userId })
      .where(and(inArray(invoices.id, ids), sql`${invoices.exportedAt} is null`));
  }
  return { day, invoices: list, accountCode: farm.xeroSalesAccountCode ?? "" };
}

/** Write access to a packaging day, for other data modules. */
export async function getPackagingDayForEdit(db: Db, actor: Actor, dayId: string) {
  return editPackagingDay(db, actor, dayId);
}
