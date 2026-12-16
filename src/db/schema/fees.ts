import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { feeModelEnum } from "./enums";
import { farms } from "./farms";

/**
 * A change to a farm's franchise fee rates, from the first of a month. A month's fees use the
 * latest change on or before it, or the farm's starting rates (farms.msf_rate_bps and
 * farms.marketing_levy_bps) before any change, so past months keep the rates they had.
 * Set by zmmc_admin only.
 */
export const feeRates = pgTable(
  "fee_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id),
    // Always the first of a month.
    effectiveFrom: date("effective_from").notNull(),
    feeModel: feeModelEnum("fee_model").notNull(),
    msfRateBps: integer("msf_rate_bps").notNull(),
    marketingLevyBps: integer("marketing_levy_bps").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    index("fee_rates_farm_id_idx").on(t.farmId),
    uniqueIndex("fee_rates_farm_month_uq").on(t.farmId, t.effectiveFrom),
    check("fee_rates_first_of_month", sql`extract(day from ${t.effectiveFrom}) = 1`),
    check("fee_rates_msf_range", sql`${t.msfRateBps} between 0 and 10000`),
    check("fee_rates_levy_range", sql`${t.marketingLevyBps} between 0 and 10000`),
  ],
);

/**
 * What a farm owes ZMMC for a calendar month: the Management Service Fee and the Marketing Levy
 * on the month's invoiced revenue, as separate amounts, made once the month is over. The figures
 * are fixed when it is made. Due 30 days after the statement date.
 * If the month's revenue changes afterwards, ZMMC can replace it: the old one is kept, marked not
 * current, with who, when and why. Never deleted.
 */
export const feeStatements = pgTable(
  "fee_statements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Shown as FS00001.
    number: integer("number").notNull().generatedAlwaysAsIdentity(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id),
    // The first of the month it covers.
    month: date("month").notNull(),
    revenuePence: integer("revenue_pence").notNull(),
    invoiceCount: integer("invoice_count").notNull(),
    msfRateBps: integer("msf_rate_bps").notNull(),
    msfPence: integer("msf_pence").notNull(),
    marketingLevyBps: integer("marketing_levy_bps").notNull(),
    levyPence: integer("levy_pence").notNull(),
    // VAT on the MSF and levy together, at the rate when the statement was made (2000 = 20%).
    vatRateBps: integer("vat_rate_bps").notNull().default(0),
    vatPence: integer("vat_pence").notNull().default(0),
    /** MSF + levy + VAT: what the farm pays. */
    totalPence: integer("total_pence").notNull(),
    statementDate: date("statement_date").notNull(),
    dueDate: date("due_date").notNull(),
    /** When the statement was emailed to the farm's owners; null until sent. */
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    paidOn: date("paid_on"),
    paidRecordedBy: text("paid_recorded_by").references(() => users.id),
    isCurrent: boolean("is_current").notNull().default(true),
    replacedAt: timestamp("replaced_at", { withTimezone: true }),
    replacedBy: text("replaced_by").references(() => users.id),
    replaceReason: text("replace_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Null when the app made it at the end of the month; set when ZMMC replaced one.
    createdBy: text("created_by").references(() => users.id),
  },
  (t) => [
    index("fee_statements_farm_id_idx").on(t.farmId),
    uniqueIndex("fee_statements_farm_month_current_uq").on(t.farmId, t.month).where(sql`${t.isCurrent}`),
    check("fee_statements_month_first", sql`extract(day from ${t.month}) = 1`),
    check("fee_statements_total", sql`${t.totalPence} = ${t.msfPence} + ${t.levyPence} + ${t.vatPence}`),
    check("fee_statements_vat_range", sql`${t.vatRateBps} between 0 and 10000`),
    check(
      "fee_statements_replace_complete",
      sql`${t.isCurrent} or (${t.replacedAt} is not null and ${t.replacedBy} is not null and ${t.replaceReason} is not null)`,
    ),
  ],
);
