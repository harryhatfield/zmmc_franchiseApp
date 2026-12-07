import { and, asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { customers, farms, feeRates, feeStatements, invoices, networkSettings, orders, packagingDays, users } from "@/db/schema";
import { addDays, todayInLondon } from "@/lib/dates";
import { type DatedRates, type FeeRates, type Fees, FEE_TERMS_DAYS, FEE_VAT_BPS, addFees, addMonths, feesOn, previousMonth, ratesFor, statementDates, statementStatus, withVat } from "@/lib/fees";
import { type Actor, canAccessAdminPanel, canManageFeeSettings, canViewFinancials } from "../permissions";
import { ForbiddenError, ValidationError } from "./errors";
import { resolveFarmScope } from "./scope";

export type MonthFees = Fees & { month: string; invoices: number; rates: FeeRates };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * The farm (scoped and audited) with its rates by month. Also makes any fee statements now due:
 * the app has no background jobs, so a month's statement is made the first time anyone looks at
 * fees after the month ends.
 */
async function scopeForFees(db: Db, actor: Actor, farmId: string | undefined, today: string = todayInLondon()) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "fee_statement" });
  if (!canViewFinancials(actor, scoped)) throw new ForbiddenError("Only the farm owner can see fees.");
  const [farm] = await db.select().from(farms).where(eq(farms.id, scoped));
  const changes: DatedRates[] = await db
    .select({ effectiveFrom: feeRates.effectiveFrom, feeModel: feeRates.feeModel, msfRateBps: feeRates.msfRateBps, marketingLevyBps: feeRates.marketingLevyBps })
    .from(feeRates)
    .where(eq(feeRates.farmId, farm.id));
  const starting: FeeRates = { feeModel: farm.feeModel, msfRateBps: farm.msfRateBps, marketingLevyBps: farm.marketingLevyBps };
  const ratesIn = (month: string) => ratesFor(month, starting, changes);
  await makeDueStatements(db, farm.id, ratesIn, today);
  return { ...farm, starting, changes, ratesIn };
}

/** VAT and the total with VAT, as stored on a statement. */
function vatFields(fees: Fees) {
  const v = withVat(fees, FEE_VAT_BPS);
  return { vatRateBps: v.vatRateBps, vatPence: v.vatPence, totalPence: v.grossPence };
}

/**
 * A farm's fee rates by month, for callers that have already scoped and checked the farm
 * (the P&L). Does not make statements.
 */
export async function farmRatesIn(db: Db, farmId: string): Promise<(month: string) => FeeRates> {
  const [farm] = await db.select().from(farms).where(eq(farms.id, farmId));
  const changes: DatedRates[] = await db
    .select({ effectiveFrom: feeRates.effectiveFrom, feeModel: feeRates.feeModel, msfRateBps: feeRates.msfRateBps, marketingLevyBps: feeRates.marketingLevyBps })
    .from(feeRates)
    .where(eq(feeRates.farmId, farmId));
  const starting: FeeRates = { feeModel: farm.feeModel, msfRateBps: farm.msfRateBps, marketingLevyBps: farm.marketingLevyBps };
  return (month: string) => ratesFor(month, starting, changes);
}

/**
 * One statement per finished month with invoiced revenue, at that month's rates. Set fee months
 * owe nothing here. Safe to run any number of times: a month with a current statement is skipped.
 */
async function makeDueStatements(db: Db, farmId: string, ratesIn: (month: string) => FeeRates, today: string) {
  const thisMonth = today.slice(0, 7);
  const rows = await db
    .select({
      month: sql<string>`to_char(${invoices.invoiceDate}, 'YYYY-MM')`,
      revenue: sql<number>`sum(${invoices.totalPence})::int`,
      count: sql<number>`count(*)::int`,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.farmId, farmId),
        sql`${invoices.invoiceDate} < ${`${thisMonth}-01`}::date`,
        sql`not exists (select 1 from fee_statements s where s.farm_id = ${farmId} and s.is_current and s.month = date_trunc('month', ${invoices.invoiceDate})::date)`,
      ),
    )
    .groupBy(sql`1`);
  for (const r of rows) {
    const rates = ratesIn(r.month);
    const revenue = Number(r.revenue);
    if (rates.feeModel !== "msf" || revenue <= 0) continue;
    const fees = feesOn(revenue, rates);
    await db
      .insert(feeStatements)
      .values({
        farmId,
        month: `${r.month}-01`,
        revenuePence: revenue,
        invoiceCount: Number(r.count),
        msfRateBps: rates.msfRateBps,
        msfPence: fees.msfPence,
        marketingLevyBps: rates.marketingLevyBps,
        levyPence: fees.levyPence,
        ...vatFields(fees),
        ...statementDates(r.month, today),
      })
      .onConflictDoNothing();
  }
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
  const today = opts.today ?? todayInLondon();
  const farm = await scopeForFees(db, actor, opts.farmId, today);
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
  /** Unpaid statements: everything owed, and the part past its due date. */
  outstandingPence: number;
  overduePence: number;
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
    const scoped = await scopeForFees(db, actor, farm.id, today); // audited per farm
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
      outstandingPence: 0,
      overduePence: 0,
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
    const unpaid = await db
      .select({
        farmId: feeStatements.farmId,
        outstanding: sql<number>`sum(${feeStatements.totalPence})::int`,
        overdue: sql<number>`coalesce(sum(${feeStatements.totalPence}) filter (where ${feeStatements.dueDate} < ${today}::date), 0)::int`,
      })
      .from(feeStatements)
      .where(and(inArray(feeStatements.farmId, rows.map((r) => r.farmId)), eq(feeStatements.isCurrent, true), sql`${feeStatements.paidOn} is null`))
      .groupBy(feeStatements.farmId);
    for (const u of unpaid) {
      const row = rows.find((r) => r.farmId === u.farmId);
      if (row) {
        row.outstandingPence = Number(u.outstanding);
        row.overduePence = Number(u.overdue);
      }
    }
  }
  return {
    month,
    lastMonth: last,
    year: Number(year),
    rows,
    totals: {
      thisMonth: addFees(rows.map((r) => r.thisMonth)),
      lastMonth: addFees(rows.map((r) => r.lastMonth)),
      yearToDate: addFees(rows.map((r) => r.yearToDate)),
      outstandingPence: rows.reduce((n, r) => n + r.outstandingPence, 0),
      overduePence: rows.reduce((n, r) => n + r.overduePence, 0),
    },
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

// ---------------------------------------------------------------------------
// Monthly fee statements: what each farm owes ZMMC for a finished month.
// ---------------------------------------------------------------------------

/** The last day of a month ("2026-02" gives "2026-02-28"). */
function monthEnd(month: string) {
  const d = new Date(`${addMonths(month, 1)}-01T00:00:00Z`);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

const statementCols = {
  id: feeStatements.id,
  number: feeStatements.number,
  farmId: feeStatements.farmId,
  month: sql<string>`to_char(${feeStatements.month}, 'YYYY-MM')`,
  revenuePence: feeStatements.revenuePence,
  invoiceCount: feeStatements.invoiceCount,
  msfRateBps: feeStatements.msfRateBps,
  msfPence: feeStatements.msfPence,
  marketingLevyBps: feeStatements.marketingLevyBps,
  levyPence: feeStatements.levyPence,
  vatRateBps: feeStatements.vatRateBps,
  vatPence: feeStatements.vatPence,
  totalPence: feeStatements.totalPence,
  statementDate: feeStatements.statementDate,
  dueDate: feeStatements.dueDate,
  paidOn: feeStatements.paidOn,
  emailedAt: feeStatements.emailedAt,
  createdAt: feeStatements.createdAt,
};

type StatementRow = Awaited<ReturnType<typeof statementRows>>[number];

function statementRows(db: Db, where: ReturnType<typeof and>) {
  return db.select(statementCols).from(feeStatements).where(where).orderBy(sql`${feeStatements.month} desc`);
}

/** Revenue invoiced now for each month a statement covers, to spot invoices dated after it was made. */
async function liveRevenue(db: Db, farmId: string, months: string[]) {
  if (!months.length) return new Map<string, number>();
  const sorted = [...months].sort();
  const byMonth = await revenueByMonth(db, farmId, `${sorted[0]}-01`, monthEnd(sorted[sorted.length - 1]));
  return new Map(months.map((m) => [m, byMonth.get(m)?.revenue ?? 0]));
}

function withStatus(rows: StatementRow[], today: string, live: Map<string, number>) {
  return rows.map((s) => ({
    ...s,
    status: statementStatus(s, today),
    /** Revenue invoiced for the month now, when it differs from the statement's. */
    revenueNow: (live.get(s.month) ?? s.revenuePence) === s.revenuePence ? null : (live.get(s.month) ?? 0),
  }));
}

export type FeeStatementSummary = ReturnType<typeof withStatus>[number];

/** Money owed on unpaid statements, and the part of it past its due date. */
export function owed(statements: { totalPence: number; status: string; dueDate: string }[]) {
  const unpaid = statements.filter((s) => s.status !== "paid");
  return {
    outstandingPence: unpaid.reduce((n, s) => n + s.totalPence, 0),
    overduePence: unpaid.filter((s) => s.status === "overdue").reduce((n, s) => n + s.totalPence, 0),
    nextDue: unpaid.map((s) => s.dueDate).sort()[0] ?? null,
  };
}

/** A farm's current fee statements, newest month first. Owner and ZMMC only. */
export async function listFeeStatements(db: Db, actor: Actor, opts: { farmId?: string; today?: string } = {}) {
  const today = opts.today ?? todayInLondon();
  const farm = await scopeForFees(db, actor, opts.farmId, today);
  const rows = await statementRows(db, and(eq(feeStatements.farmId, farm.id), eq(feeStatements.isCurrent, true)));
  const statements = withStatus(rows, today, await liveRevenue(db, farm.id, rows.map((r) => r.month)));
  return { farm: { id: farm.id, name: farm.name }, statements, ...owed(statements) };
}

/** Every current statement across the network (archived farms included if they still owe). ZMMC only. */
export async function allFeeStatements(db: Db, actor: Actor, opts: { today?: string; show?: "unpaid" | "all" } = {}) {
  if (!canAccessAdminPanel(actor)) throw new ForbiddenError();
  const today = opts.today ?? todayInLondon();
  const farmRows = await db.select({ id: farms.id, name: farms.name, status: farms.status }).from(farms).orderBy(asc(farms.name));
  const out: (FeeStatementSummary & { farmName: string })[] = [];
  for (const farm of farmRows) {
    // Make due statements for active farms; archived farms only show what they already have.
    if (farm.status !== "archived") await scopeForFees(db, actor, farm.id, today);
    else await resolveFarmScope(db, actor, farm.id, { entity: "fee_statement" });
    const rows = await statementRows(db, and(eq(feeStatements.farmId, farm.id), eq(feeStatements.isCurrent, true)));
    const list = withStatus(rows, today, await liveRevenue(db, farm.id, rows.map((r) => r.month)));
    out.push(...list.map((s) => ({ ...s, farmName: farm.name })));
  }
  out.sort((a, b) => (a.month === b.month ? a.farmName.localeCompare(b.farmName) : b.month.localeCompare(a.month)));
  const statements = opts.show === "all" ? out : out.filter((s) => s.status !== "paid");
  return { statements, ...owed(out) };
}

/**
 * One statement with what the printed copy needs: the farm's name and address and the invoices
 * it covers. Replaced statements can still be opened, marked as replaced.
 */
export async function getFeeStatement(db: Db, actor: Actor, statementId: string, opts: { today?: string } = {}) {
  const today = opts.today ?? todayInLondon();
  const [head] = await db.select({ farmId: feeStatements.farmId }).from(feeStatements).where(eq(feeStatements.id, statementId));
  if (!head) throw new ValidationError("Statement not found.");
  const farm = await scopeForFees(db, actor, head.farmId, today);
  const [row] = await db
    .select({ ...statementCols, isCurrent: feeStatements.isCurrent, replacedAt: feeStatements.replacedAt, replaceReason: feeStatements.replaceReason })
    .from(feeStatements)
    .where(eq(feeStatements.id, statementId));
  const live = await liveRevenue(db, farm.id, [row.month]);
  const [statement] = withStatus([row], today, live);
  const monthInvoices = await db
    .select({ id: invoices.id, number: invoices.number, invoiceDate: invoices.invoiceDate, totalPence: invoices.totalPence, customerName: customers.name })
    .from(invoices)
    .innerJoin(orders, eq(orders.id, invoices.orderId))
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(
      and(
        eq(invoices.farmId, farm.id),
        gte(invoices.invoiceDate, `${row.month}-01`),
        sql`${invoices.invoiceDate} < (${`${row.month}-01`}::date + interval '1 month')`,
      ),
    )
    .orderBy(asc(invoices.invoiceDate), asc(invoices.number));
  let replacement: { id: string; number: number } | null = null;
  if (!row.isCurrent) {
    const [r] = await db
      .select({ id: feeStatements.id, number: feeStatements.number })
      .from(feeStatements)
      .where(and(eq(feeStatements.farmId, farm.id), eq(feeStatements.isCurrent, true), sql`${feeStatements.month} = ${`${row.month}-01`}::date`));
    replacement = r ?? null;
  }
  return {
    statement: { ...statement, isCurrent: row.isCurrent, replacedAt: row.replacedAt, replaceReason: row.replaceReason },
    replacement,
    farm: {
      id: farm.id,
      name: farm.name,
      contactName: farm.contactName,
      contactEmail: farm.contactEmail,
      address: [farm.addressLine1, farm.addressLine2, farm.town, farm.postcode].filter((l): l is string => Boolean(l?.trim())),
    },
    invoices: monthInvoices,
  };
}

async function statementForZmmc(db: Db, actor: Actor, statementId: string) {
  const [row] = await db.select().from(feeStatements).where(eq(feeStatements.id, statementId));
  if (!row) throw new ValidationError("Statement not found.");
  await resolveFarmScope(db, actor, row.farmId, { entity: "fee_statement", action: "farm_data.update" });
  return row;
}

/** Record that a statement was paid, or clear a payment recorded by mistake (paidOn null). ZMMC staff. */
export async function recordFeePayment(db: Db, actor: Actor, input: { statementId: string; paidOn: string | null; today?: string }) {
  if (!canAccessAdminPanel(actor)) throw new ForbiddenError("Only ZMMC can record fee payments.");
  const row = await statementForZmmc(db, actor, input.statementId);
  if (!row.isCurrent) throw new ValidationError("This statement was replaced. Record the payment on the new one.");
  const today = input.today ?? todayInLondon();
  if (input.paidOn !== null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn) || Number.isNaN(Date.parse(input.paidOn))) throw new ValidationError("Enter the date it was paid.");
    if (input.paidOn > today) throw new ValidationError("The payment date cannot be in the future.");
    if (input.paidOn < row.statementDate) throw new ValidationError("The payment date cannot be before the statement date.");
  }
  const [updated] = await db
    .update(feeStatements)
    .set({ paidOn: input.paidOn, paidRecordedBy: input.paidOn ? actor.userId : null })
    .where(eq(feeStatements.id, row.id))
    .returning();
  return updated;
}

/**
 * Reissue an unpaid statement at the month's figures now, for when invoices for the month changed
 * after it was made. The old statement is kept, marked as replaced. zmmc_admin only.
 */
export async function replaceFeeStatement(db: Db, actor: Actor, input: { statementId: string; reason: string; today?: string }) {
  if (!canManageFeeSettings(actor)) throw new ForbiddenError("Only a ZMMC admin can reissue a statement.");
  const row = await statementForZmmc(db, actor, input.statementId);
  if (!row.isCurrent) throw new ValidationError("This statement was already replaced.");
  if (row.paidOn) throw new ValidationError("This statement is paid. Clear the payment first if it was recorded by mistake.");
  const reason = input.reason.trim();
  if (reason.length < 3) throw new ValidationError("Say why the statement is being reissued.");
  if (reason.length > 500) throw new ValidationError("Keep the reason to 500 characters.");
  const today = input.today ?? todayInLondon();
  const month = String(row.month).slice(0, 7);
  const farm = await scopeForFees(db, actor, row.farmId, today);
  const live = (await revenueByMonth(db, row.farmId, `${month}-01`, monthEnd(month))).get(month) ?? { revenue: 0, count: 0 };
  const rates: FeeRates = { feeModel: "msf", msfRateBps: row.msfRateBps, marketingLevyBps: row.marketingLevyBps };
  // Keep the month's rates as they are now (an admin may have corrected them since).
  const nowRates = farm.ratesIn(month);
  const useRates = nowRates.feeModel === "msf" ? nowRates : rates;
  const fees = feesOn(live.revenue, useRates);
  await db
    .update(feeStatements)
    .set({ isCurrent: false, replacedAt: new Date(), replacedBy: actor.userId, replaceReason: reason })
    .where(eq(feeStatements.id, row.id));
  const [created] = await db
    .insert(feeStatements)
    .values({
      farmId: row.farmId,
      month: `${month}-01`,
      revenuePence: live.revenue,
      invoiceCount: live.count,
      msfRateBps: useRates.msfRateBps,
      msfPence: fees.msfPence,
      marketingLevyBps: useRates.marketingLevyBps,
      levyPence: fees.levyPence,
      ...vatFields(fees),
      statementDate: today,
      dueDate: addDays(today, FEE_TERMS_DAYS),
      createdBy: actor.userId,
    })
    .returning();
  return created;
}

// ---------------------------------------------------------------------------
// ZMMC's details on statements, and emailing new statements.
// ---------------------------------------------------------------------------

export type ZmmcDetails = {
  zmmcName: string | null;
  zmmcAddress: string | null;
  zmmcCompanyNumber: string | null;
  zmmcVatNumber: string | null;
  zmmcEmail: string | null;
  zmmcPhone: string | null;
  bankAccountName: string | null;
  bankSortCode: string | null;
  bankAccountNumber: string | null;
};

const zmmcCols = {
  zmmcName: networkSettings.zmmcName,
  zmmcAddress: networkSettings.zmmcAddress,
  zmmcCompanyNumber: networkSettings.zmmcCompanyNumber,
  zmmcVatNumber: networkSettings.zmmcVatNumber,
  zmmcEmail: networkSettings.zmmcEmail,
  zmmcPhone: networkSettings.zmmcPhone,
  bankAccountName: networkSettings.bankAccountName,
  bankSortCode: networkSettings.bankSortCode,
  bankAccountNumber: networkSettings.bankAccountNumber,
};

/** ZMMC's name, address, numbers and bank details, as printed on every statement. Not farm data. */
export async function getZmmcDetails(db: Db): Promise<ZmmcDetails> {
  const [row] = await db.select(zmmcCols).from(networkSettings).limit(1);
  return row ?? Object.fromEntries(Object.keys(zmmcCols).map((k) => [k, null])) as ZmmcDetails;
}

/** What a statement needs that is not yet filled in. */
export function missingZmmcDetails(d: ZmmcDetails): string[] {
  const need: [keyof ZmmcDetails, string][] = [
    ["zmmcName", "company name"],
    ["zmmcAddress", "address"],
    ["zmmcVatNumber", "VAT number"],
    ["bankAccountName", "bank account name"],
    ["bankSortCode", "sort code"],
    ["bankAccountNumber", "account number"],
  ];
  return need.filter(([k]) => !d[k]?.trim()).map(([, label]) => label);
}

/** Save ZMMC's details. zmmc_admin only. Sort code is stored as 12-34-56. */
export async function saveZmmcDetails(db: Db, actor: Actor, input: Partial<Record<keyof ZmmcDetails, string | null | undefined>>) {
  if (!canManageFeeSettings(actor)) throw new ForbiddenError("Only a ZMMC admin can change ZMMC's details.");
  const v = (s: string | null | undefined) => s?.trim() || null;
  const values: ZmmcDetails = {
    zmmcName: v(input.zmmcName),
    zmmcAddress: v(input.zmmcAddress),
    zmmcCompanyNumber: v(input.zmmcCompanyNumber)?.toUpperCase() ?? null,
    zmmcVatNumber: v(input.zmmcVatNumber)?.toUpperCase().replace(/\s+/g, " ") ?? null,
    zmmcEmail: v(input.zmmcEmail),
    zmmcPhone: v(input.zmmcPhone),
    bankAccountName: v(input.bankAccountName),
    bankSortCode: null,
    bankAccountNumber: v(input.bankAccountNumber)?.replace(/\s+/g, "") ?? null,
  };
  const sort = v(input.bankSortCode)?.replace(/[\s-]/g, "");
  if (sort) {
    if (!/^\d{6}$/.test(sort)) throw new ValidationError("Enter the sort code as six digits, such as 12-34-56.");
    values.bankSortCode = `${sort.slice(0, 2)}-${sort.slice(2, 4)}-${sort.slice(4)}`;
  }
  if (values.bankAccountNumber && !/^\d{8}$/.test(values.bankAccountNumber)) throw new ValidationError("Enter the account number as eight digits.");
  if (values.zmmcCompanyNumber && !/^[A-Z0-9]{8}$/.test(values.zmmcCompanyNumber)) throw new ValidationError("Enter the company number as eight characters, such as 01234567.");
  if (values.zmmcVatNumber && !/^(GB)?\s?\d{3}\s?\d{4}\s?\d{2}(\s?\d{3})?$/.test(values.zmmcVatNumber)) throw new ValidationError("Enter the VAT number, such as GB 123 4567 89.");
  if (values.zmmcEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.zmmcEmail)) throw new ValidationError("Enter a valid email address.");
  for (const [k, max] of [["zmmcName", 120], ["zmmcAddress", 400], ["zmmcPhone", 40], ["bankAccountName", 120]] as const) {
    if ((values[k]?.length ?? 0) > max) throw new ValidationError(`That is too long: ${max} characters at most.`);
  }
  await db
    .insert(networkSettings)
    .values({ id: true, ...values, updatedBy: actor.userId, updatedAt: new Date() })
    .onConflictDoUpdate({ target: networkSettings.id, set: { ...values, updatedBy: actor.userId, updatedAt: new Date() } });
  return values;
}

export type StatementEmail = {
  id: string;
  number: number;
  farmName: string;
  month: string;
  msfPence: number;
  msfRateBps: number;
  levyPence: number;
  marketingLevyBps: number;
  vatPence: number;
  vatRateBps: number;
  totalPence: number;
  dueDate: string;
  to: string[];
};

/**
 * Current unpaid statements not yet emailed, claimed so that no other request emails them too.
 * Goes to the farm's active owners, or the farm's contact email if it has none. Statements with
 * nobody to send to are left unclaimed. Not a user read: called by the app itself.
 */
export async function claimStatementsToEmail(db: Db, limit = 20): Promise<StatementEmail[]> {
  const rows = await db
    .select({ id: feeStatements.id, farmId: feeStatements.farmId })
    .from(feeStatements)
    .where(and(eq(feeStatements.isCurrent, true), sql`${feeStatements.emailedAt} is null`, sql`${feeStatements.paidOn} is null`))
    .limit(limit);
  const out: StatementEmail[] = [];
  for (const r of rows) {
    const owners = await db
      .select({ email: users.email })
      .from(users)
      .where(and(eq(users.farmId, r.farmId), eq(users.role, "farm_owner"), sql`${users.disabledAt} is null`));
    const [farm] = await db.select({ name: farms.name, contactEmail: farms.contactEmail }).from(farms).where(eq(farms.id, r.farmId));
    const to = owners.length ? owners.map((o) => o.email) : farm.contactEmail ? [farm.contactEmail] : [];
    if (!to.length) continue;
    const [claimed] = await db
      .update(feeStatements)
      .set({ emailedAt: new Date() })
      .where(and(eq(feeStatements.id, r.id), sql`${feeStatements.emailedAt} is null`))
      .returning();
    if (!claimed) continue; // another request got there first
    out.push({
      id: claimed.id,
      number: claimed.number,
      farmName: farm.name,
      month: String(claimed.month).slice(0, 7),
      msfPence: claimed.msfPence,
      msfRateBps: claimed.msfRateBps,
      levyPence: claimed.levyPence,
      marketingLevyBps: claimed.marketingLevyBps,
      vatPence: claimed.vatPence,
      vatRateBps: claimed.vatRateBps,
      totalPence: claimed.totalPence,
      dueDate: claimed.dueDate,
      to,
    });
  }
  return out;
}

/** Undo a claim when the email failed, so the next request tries again. */
export async function releaseStatementEmail(db: Db, statementId: string) {
  await db.update(feeStatements).set({ emailedAt: null }).where(eq(feeStatements.id, statementId));
}
