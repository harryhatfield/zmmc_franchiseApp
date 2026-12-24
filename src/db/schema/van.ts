import { sql } from "drizzle-orm";
import { check, index, integer, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { correction, correctionComplete } from "./corrections";
import { farms } from "./farms";
import { orders, packagingDays } from "./sales";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const farmId = () =>
  uuid("farm_id")
    .notNull()
    .references(() => farms.id);
// The driver: they are signed in on their own phone.
const createdBy = () =>
  text("created_by")
    .notNull()
    .references(() => users.id);
const celsius = (name: string) => numeric(name, { precision: 4, scale: 1, mode: "number" });

/** Food safety record: a van loaded, with a bird probed and the van's air read. One with no orders was too warm to leave. */
export const vanLoads = pgTable(
  "van_loads",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    packagingDayId: uuid("packaging_day_id")
      .notNull()
      .references(() => packagingDays.id),
    loadedAt: timestamp("loaded_at", { withTimezone: true }).notNull(),
    birdTemperatureC: celsius("bird_temperature_c").notNull(),
    vanTemperatureC: celsius("van_temperature_c").notNull(),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("van_loads_day_idx").on(t.packagingDayId, t.loadedAt),
    check("van_loads_range", sql`${t.birdTemperatureC} between -30 and 60 and ${t.vanTemperatureC} between -30 and 60`),
    correctionComplete("van_loads_correction_complete", t),
  ],
);

/** Food safety record: an order put on a van with its labels and seals checked, and what was in it at that moment. */
export const vanLoadOrders = pgTable(
  "van_load_orders",
  {
    // The load's id and the order's id together, so a resend is stored once.
    id: text("id").primaryKey(),
    farmId: farmId(),
    loadId: uuid("load_id")
      .notNull()
      .references(() => vanLoads.id),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    birds: integer("birds").notNull(),
    grams: integer("grams").notNull(),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("van_load_orders_load_idx").on(t.loadId),
    index("van_load_orders_order_idx").on(t.orderId),
    check("van_load_orders_amounts", sql`${t.birds} >= 0 and ${t.grams} > 0`),
    correctionComplete("van_load_orders_correction_complete", t),
  ],
);

/**
 * Food safety record: what happened at a customer. "held": a bird was above the limit and nothing was
 * handed over; it can be probed again. "delivered" and "not_delivered" end that order's time on the van.
 */
export const deliveryChecks = pgTable(
  "delivery_checks",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    loadId: uuid("load_id")
      .notNull()
      .references(() => vanLoads.id),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    outcome: text("outcome").$type<"delivered" | "held" | "not_delivered">().notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
    vanTemperatureC: celsius("van_temperature_c"),
    // Only probed when the van is above the limit.
    birdTemperatureC: celsius("bird_temperature_c"),
    receivedBy: text("received_by"),
    reason: text("reason"),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("delivery_checks_load_idx").on(t.loadId),
    index("delivery_checks_order_idx").on(t.orderId),
    check(
      "delivery_checks_outcome",
      sql`(${t.outcome} = 'delivered' and ${t.vanTemperatureC} is not null and ${t.receivedBy} is not null)
        or (${t.outcome} = 'held' and ${t.vanTemperatureC} is not null and ${t.birdTemperatureC} is not null)
        or (${t.outcome} = 'not_delivered' and ${t.reason} is not null)`,
    ),
    check("delivery_checks_range", sql`coalesce(${t.vanTemperatureC}, 0) between -30 and 60 and coalesce(${t.birdTemperatureC}, 0) between -30 and 60`),
    correctionComplete("delivery_checks_correction_complete", t),
  ],
);
