import { and, asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { customers, farms, invoices, orders, packagingDays } from "@/db/schema";
import { todayInLondon } from "@/lib/dates";
import { type Fees, addFees, feesOn, previousMonth } from "@/lib/fees";
import { type Actor, canAccessAdminPanel, canViewFinancials } from "../permissions";
import { ForbiddenError, ValidationError } from "./errors";
import { resolveFarmScope } from "./scope";

export type MonthFees = Fees & { month: string; invoices: number };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

async function scopeForFees(db: Db, actor: Actor, farmId: string | undefined) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "fee_statement" });
  if (!canViewFinancials(actor, scoped)) throw new ForbiddenError("Only the farm owner can see fees.");
  const [farm] = await db.select().from(farms).where(eq(farms.id, scoped));
  return farm;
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
    months.push({ month, invoices: got?.count ?? 0, ...feesOn(got?.revenue ?? 0, farm) });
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
    farm: { id: farm.id, name: farm.name, feeModel: farm.feeModel, msfRateBps: farm.msfRateBps, marketingLevyBps: farm.marketingLevyBps },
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
  feeModel: "msf" | "set_fee";
  msfRateBps: number;
  marketingLevyBps: number;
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
    await scopeForFees(db, actor, farm.id); // audited per farm
    const byMonth = await revenueByMonth(db, farm.id, from, today);
    const fees = (m: string) => feesOn(byMonth.get(m)?.revenue ?? 0, farm);
    rows.push({
      farmId: farm.id,
      farmName: farm.name,
      feeModel: farm.feeModel,
      msfRateBps: farm.msfRateBps,
      marketingLevyBps: farm.marketingLevyBps,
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
