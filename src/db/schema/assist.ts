import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { correction, correctionComplete } from "./corrections";
import { slaughterCheckEnum, stunnerUnitEnum } from "./enums";
import { farms } from "./farms";
import { slaughterDays } from "./slaughter";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const farmId = () =>
  uuid("farm_id")
    .notNull()
    .references(() => farms.id);
// Records from an iPad: created_by is the user who set the iPad up, person_id who tapped.
const createdBy = () =>
  text("created_by")
    .notNull()
    .references(() => users.id);

/** The names staff tap in Slaughter Assist. Not app users: they never sign in. Removing one keeps the row. */
export const slaughterPeople = pgTable(
  "slaughter_people",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    name: text("name").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [index("slaughter_people_farm_id_idx").on(t.farmId)],
);

/** An iPad set up for Slaughter Assist at one farm. It holds a random token; only its hash is kept here. */
export const farmDevices = pgTable(
  "farm_devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    // Where it is being used now, shown on the station page of the other iPads.
    station: text("station"),
    personId: uuid("person_id").references(() => slaughterPeople.id),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: text("revoked_by").references(() => users.id),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [index("farm_devices_farm_id_idx").on(t.farmId)],
);

/** A one-time code that sets up an iPad. Lasts ten minutes. */
export const deviceCodes = pgTable("device_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  farmId: farmId(),
  codeHash: text("code_hash").notNull().unique(),
  deviceName: text("device_name").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
  createdBy: createdBy(),
});

/**
 * Food safety record: a stunner check or fault, or the food chain information (FCI) being
 * confirmed. A later one takes over from an earlier one; both stay.
 */
export const slaughterChecks = pgTable(
  "slaughter_checks",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: uuid("slaughter_day_id")
      .notNull()
      .references(() => slaughterDays.id),
    kind: slaughterCheckEnum("kind").notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
    // Stunner checks and faults.
    unit: stunnerUnitEnum("unit"),
    // FCI.
    birdsSet: integer("birds_set"),
    birdsReceived: integer("birds_received"),
    deadOnArrival: integer("dead_on_arrival"),
    // The wording of what was ticked, as it stood that day.
    confirmed: jsonb("confirmed").$type<string[]>(),
    personId: uuid("person_id").references(() => slaughterPeople.id),
    deviceId: uuid("device_id").references(() => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("slaughter_checks_day_idx").on(t.slaughterDayId, t.checkedAt),
    check("slaughter_checks_stunner_unit", sql`(${t.kind} = 'fci') = (${t.unit} is null)`),
    check(
      "slaughter_checks_fci_numbers",
      sql`${t.kind} <> 'fci' or (${t.birdsReceived} is not null and ${t.deadOnArrival} is not null and ${t.deadOnArrival} between 0 and ${t.birdsReceived} and ${t.birdsReceived} <= 20000)`,
    ),
    correctionComplete("slaughter_checks_correction_complete", t),
  ],
);

/** Food safety record: a bird's neck cut and its bleed started in a cone. Its slaughter_birds row, once it is out, points here. */
export const coneFills = pgTable(
  "cone_fills",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: uuid("slaughter_day_id")
      .notNull()
      .references(() => slaughterDays.id),
    cone: integer("cone").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    personId: uuid("person_id").references(() => slaughterPeople.id),
    deviceId: uuid("device_id").references(() => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("cone_fills_day_idx").on(t.slaughterDayId, t.startedAt),
    check("cone_fills_cone_range", sql`${t.cone} between 1 and 5`),
    correctionComplete("cone_fills_correction_complete", t),
  ],
);
