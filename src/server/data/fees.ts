import { and, asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { customers, farms, feeRates, invoices, orders, packagingDays, users } from "@/db/schema";
import { todayInLondon } from "@/lib/dates";
import { type DatedRates, type FeeRates, type Fees, addFees, feesOn, previousMonth, ratesFor } from "@/lib/fees";
import { type Actor, canAccessAdminPanel, canManageFeeSettings, canViewFinancials } from "../permissions";
import { ForbiddenError, ValidationError } from "./errors";
import { resolveFarmScope } from "./scope";

export type MonthFees = Fees & { month: string; invoices: number; rates: FeeRates };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

async function scopeForFees(db: Db, actor: Actor, farmId: string | undefined) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "fee_statement" });
  if (!canViewFinancials(actor, scoped)) throw new ForbiddenError("Only the farm owner can see fees.");
  const [farm] = await db.select().from(farms).where(eq(farms.id, scoped));
  const changes: DatedRates[] = await db
    .select({ effectiveFrom: feeRates.effectiveFrom, feeModel: feeRates.feeModel, msfRateBps: feeRates.msfRateBps, marketingLevyBps: feeRates.marketingLevyBps })
    .from(feeRates)
    .where(eq(feeRates.farmId, farm.id));
  const starting: FeeRates = { feeModel: farm.feeModel, msfRateBps: farm.msfRateBps, marketingLevyBps: farm.marketingLevyBps };
  return { ...farm, starting, changes, ratesIn: (month: string) => ratesFor(month, starting, changes) };
}

/** Invoiced revenue per month for a farm between two dates (inclusive). */
async function revenueByMonth(db: Db, farmId: string, from: string, to: string) {
  const rows = await db
    .select({
      month: sql<string>`to_char(${invoices.invoiceDate}, 'YYYY-MM')`,
      revenue: sql<number>`coalesce(sum(${invoices.totalPence}), 0)::int`,
      count: sql<number>`count(*)::int`,
    })
    .from(invoices)
    .where(and(eq(invoices.farmId, farmId), gte(invoices.invoiceDate, from), lte(invoices.invoiceDate, to)))
    .groupBy(sql`1`);
  return new Map(rows.map((r) => [r.month, { revenue: Number(r.revenue), count: Number(r.count) }]));
}

/**
 * A farm's franchise fee statement for a year: each month's invoiced revenue with the Management
 * Service Fee and Marketing Levy on it. For the current year, months up to this one. With `month`,
 * also that month's invoices. Packed orders not yet invoiced are counted separately, as they are
 * not revenue until invoiced. Farm owner and ZMMC only.
 */
export async function farmFeeStatement(db: Db, actor: Actor, opts: { farmId?: string; year?: number; month?: string; today?: string } = {}) {
  const farm = await scopeForFees(db, actor, opts.farmId);
  const today = opts.today ?? todayInLondon();
  const thisYear = Number(today.slice(0, 4));
  const year = opts.year ?? thisYear;
  if (!Number.isInteger(year) || year < 2020 || year > thisYear + 1) throw new ValidationError("Choose a year.");
  if (opts.month && (!MONTH.test(opts.month) || !opts.month.startsWith(String(year)))) throw new ValidationError("Choose a month in the year.");

  const lastMonth = year < thisYear ? 12 : year === thisYear ? Number(today.slice(5, 7)) : 0;
  const byMonth = await revenueByMonth(db, farm.id, `${year}-01-01`, `${year}-12-31`);
  const months: MonthFees[] = [];
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, "0")}`;
    const got = byMonth.get(month);
    if (m > lastMonth && !got) continue;
    const rates = farm.ratesIn(month);
    months.push({ month, invoices: got?.count ?? 0, rates, ...feesOn(got?.revenue ?? 0, rates) });
  }
  // Leave out empty months before the first invoice, keeping at least the latest month.
  while (months.length > 1 && months[0].invoices === 0) months.shift();

  const years = await db
    .selectDistinct({ year: sql<number>`extract(year from ${invoices.invoiceDate})::int` })
    .from(invoices)
    .where(eq(invoices.farmId, farm.id));
  const yearList = [...new Set([thisYear, ...years.map((y) => Number(y.year))])].sort((a, b) => b - a);

  const [pending] = await db
    .select({ orders: sql<number>`count(*)::int`, first: sql<string | null>`min(${packagingDays.date})::text` })
    .from(orders)
    .innerJoin(packagingDays, eq(packagingDays.id, orders.packagingDayId))
    .where(and(eq(orders.farmId, farm.id), eq(orders.status, "packed")));

  const monthInvoices = opts.month
    ? await db
        .select({ id: invoices.id, number: invoices.number, invoiceDate: invoices.invoiceDate, totalPence: invoices.totalPence, customerName: customers.name, packagingDayId: orders.packagingDayId, orderId: orders.id })
        .from(invoices)
        .innerJoin(orders, eq(orders.id, invoices.orderId))
        .innerJoin(customers, eq(customers.id, orders.customerId))
        .where(and(eq(invoices.farmId, farm.id), gte(invoices.invoiceDate, `${opts.month}-01`), sql`${invoices.invoiceDate} < (${`${opts.month}-01`}::date + interval '1 month')`))
        .orderBy(asc(invoices.invoiceDate), asc(invoices.number))
    : null;

  return {
    farm: { id: farm.id, name: farm.name },
    // The rates in force this month.
    current: farm.ratesIn(today.slice(0, 7)),
    year,
    month: opts.month ?? null,
    years: yearList,
    months,
    total: { ...addFees(months), invoices: months.reduce((s, m) => s + m.invoices, 0) },
    notInvoiced: { orders: Number(pending?.orders ?? 0), since: pending?.first ?? null },
    monthInvoices,
  };
}

export type FarmFeesRow = {
  farmId: string;
  farmName: string;
  /** The rates in force this month. */
  current: FeeRates;
  thisMonth: Fees;
  lastMonth: Fees;
  yearToDate: Fees;
  notInvoiced: number;
};

/** Fees across the network: this month, last month and the year to date, per farm. ZMMC only. */
export async function networkFees(db: Db, actor: Actor, opts: { today?: string } = {}) {
  if (!canAccessAdminPanel(actor)) throw new ForbiddenError();
  const today = opts.today ?? todayInLondon();
  const month = today.slice(0, 7);
  const last = previousMonth(month);
  const year = today.slice(0, 4);
  const from = last < `${year}-01` ? `${last}-01` : `${year}-01-01`;
  const farmRows = await db.select().from(farms).where(ne(farms.status, "archived")).orderBy(asc(farms.name));

  const rows: FarmFeesRow[] = [];
  for (const farm of farmRows) {
    const scoped = await scopeForFees(db, actor, farm.id); // audited per farm
    const byMonth = await revenueByMonth(db, farm.id, from, today);
    const fees = (m: string) => feesOn(byMonth.get(m)?.revenue ?? 0, scoped.ratesIn(m));
    rows.push({
      farmId: farm.id,
      farmName: farm.name,
      current: scoped.ratesIn(month),
      thisMonth: fees(month),
      lastMonth: fees(last),
      // Year to date fees: each month rounded, as on the farm's statement.
      yearToDate: addFees([...byMonth.keys()].filter((m) => m.startsWith(year)).map(fees)),
      notInvoiced: 0,
    });
  }
  if (rows.length) {
    const pending = await db
      .select({ farmId: orders.farmId, n: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(inArray(orders.farmId, rows.map((r) => r.farmId)), eq(orders.status, "packed")))
      .groupBy(orders.farmId);
    for (const p of pending) {
      const row = rows.find((r) => r.farmId === p.farmId);
      if (row) row.notInvoiced = Number(p.n);
    }
  }
  return {
    month,
    lastMonth: last,
    year: Number(year),
    rows,
    totals: { thisMonth: addFees(rows.map((r) => r.thisMonth)), lastMonth: addFees(rows.map((r) => r.lastMonth)), yearToDate: addFees(rows.map((r) => r.yearToDate)) },
  };
}

/**
 * A farm's fee rates over time: the starting rates, then each dated change with who made it.
 * Anyone who can see the farm's fees can see these.
 */
export async function feeRateHistory(db: Db, actor: Actor, farmId: string) {
  const farm = await scopeForFees(db, actor, farmId);
  const rows = await db
    .select({
      id: feeRates.id,
      effectiveFrom: feeRates.effectiveFrom,
      feeModel: feeRates.feeModel,
      msfRateBps: feeRates.msfRateBps,
      marketingLevyBps: feeRates.marketingLevyBps,
      note: feeRates.note,
      createdAt: feeRates.createdAt,
      createdBy: sql<string>`coalesce(${users.name}, ${users.email})`,
    })
    .from(feeRates)
    .innerJoin(users, eq(users.id, feeRates.createdBy))
    .where(eq(feeRates.farmId, farm.id))
    .orderBy(asc(feeRates.effectiveFrom));
  return { starting: farm.starting, changes: rows };
}

/**
 * Change a farm's fee rates from the first of a month ("2027-04"). Months before keep their rates.
 * A second change for the same month replaces the first. zmmc_admin only.
 */
export async function setFeeRates(
  db: Db,
  actor: Actor,
  input: { farmId: string; from: string; feeModel: "msf" | "set_fee"; msfRateBps: number; marketingLevyBps: number; note?: string | null; today?: string },
) {
  if (!canManageFeeSettings(actor)) throw new ForbiddenError("Only a ZMMC admin can change fee rates.");
  const farmId = await resolveFarmScope(db, actor, input.farmId, { entity: "fee_rates", action: "farm_data.update" });
  if (!MONTH.test(input.from)) throw new ValidationError("Choose the month the new rates start.");
  const thisYear = Number((input.today ?? todayInLondon()).slice(0, 4));
  if (Number(input.from.slice(0, 4)) < 2020 || Number(input.from.slice(0, 4)) > thisYear + 2) throw new ValidationError("Choose a month within the next two years.");
  if (input.feeModel !== "msf" && input.feeModel !== "set_fee") throw new ValidationError("Choose how the farm pays.");
  for (const [bps, what] of [[input.msfRateBps, "Management Service Fee"], [input.marketingLevyBps, "Marketing Levy"]] as const) {
    if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new ValidationError(`Enter the ${what} as a percentage from 0 to 100.`);
  }
  const note = input.note?.trim() || null;
  if (note && note.length > 500) throw new ValidationError("Keep the note to 500 characters.");
  const values = { feeModel: input.feeModel, msfRateBps: input.msfRateBps, marketingLevyBps: input.marketingLevyBps, note, createdBy: actor.userId, createdAt: new Date() };
  const [row] = await db
    .insert(feeRates)
    .values({ farmId, effectiveFrom: `${input.from}-01`, ...values })
    .onConflictDoUpdate({ target: [feeRates.farmId, feeRates.effectiveFrom], set: values })
    .returning();
  return row;
}
