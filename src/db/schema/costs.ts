import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { costCategoryEnum } from "./enums";
import { farms } from "./farms";
import { seasons } from "./operations";

/**
 * A cost the farm paid, for its P&L: excluding VAT (farms reclaim it), in pence. Entered by the
 * owner (or ZMMC). Removing one keeps the row, marked removed, with who and when.
 */
export const farmCosts = pgTable(
  "farm_costs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => seasons.id),
    date: date("date").notNull(),
    category: costCategoryEnum("category").notNull(),
    amountPence: integer("amount_pence").notNull(),
    supplier: text("supplier"),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    updatedBy: text("updated_by").references(() => users.id),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: text("removed_by").references(() => users.id),
  },
  (t) => [
    index("farm_costs_farm_id_idx").on(t.farmId),
    index("farm_costs_season_id_idx").on(t.seasonId),
    check("farm_costs_amount_range", sql`${t.amountPence} between 1 and 100000000`),
    check("farm_costs_removed_complete", sql`(${t.removedAt} is null) = (${t.removedBy} is null)`),
  ],
);

/**
 * ZMMC's standard cost per bird for each category, network-wide: the P&L budget. Chicks, feed,
 * bedding and vet are per chick placed; packaging, processing, labour and delivery per bird
 * slaughtered. Pence per bird with two decimals (so 1.5p is 150), set by zmmc_admin.
 */
export const costStandards = pgTable(
  "cost_standards",
  {
    category: costCategoryEnum("category").primaryKey(),
    centipencePerBird: integer("centipence_per_bird").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by").references(() => users.id),
  },
  (t) => [check("cost_standards_range", sql`${t.centipencePerBird} between 0 and 10000000`)],
);
