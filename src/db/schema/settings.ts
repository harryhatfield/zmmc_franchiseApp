import { sql } from "drizzle-orm";
import { boolean, check, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { DEFAULT_MORTALITY_ALERT_BPS } from "../../lib/mortality";
import { users } from "./auth";

/**
 * Network-wide settings, one row (id is always true). Edited in the admin panel.
 */
export const networkSettings = pgTable(
  "network_settings",
  {
    id: boolean("id").primaryKey().default(true),
    // Batch mortality alert threshold in basis points (700 = 7%), same for every farm.
    mortalityAlertBps: integer("mortality_alert_bps").notNull().default(DEFAULT_MORTALITY_ALERT_BPS),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by").references(() => users.id),
  },
  (t) => [
    check("network_settings_single_row", sql`${t.id} = true`),
    check("network_settings_mortality_range", sql`${t.mortalityAlertBps} between 0 and 10000`),
  ],
);
