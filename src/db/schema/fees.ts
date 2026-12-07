import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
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
