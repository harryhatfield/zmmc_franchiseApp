import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { correction, correctionComplete } from "./corrections";
import { slaughterCheckEnum, stunnerUnitEnum, unfitReasonEnum } from "./enums";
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

/**
 * Food safety record: the food chain information typed in for birds that are not one of the farm's
 * batches, which may be another farm's. A slaughter day has either a batch or one current row here.
 */
export const slaughterSources = pgTable(
  "slaughter_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    slaughterDayId: uuid("slaughter_day_id")
      .notNull()
      .references(() => slaughterDays.id),
    ownBirds: boolean("own_birds").notNull(),
    // Where the birds were reared. For the farm's own birds, copied from the farm that day.
    farmName: text("farm_name").notNull(),
    cph: text("cph"),
    address: text("address"),
    producerName: text("producer_name"),
    producerPhone: text("producer_phone"),
    vetPractice: text("vet_practice"),
    batchRef: text("batch_ref").notNull(),
    breed: text("breed").notNull(),
    ageWeeks: integer("age_weeks").notNull(),
    birdsSet: integer("birds_set"),
    // Null: none given.
    medicines: text("medicines"),
    withdrawalEnded: date("withdrawal_ended"),
    salmonella: text("salmonella").$type<"negative" | "positive" | "not_tested">().notNull(),
    salmonellaTestedOn: date("salmonella_tested_on"),
    // Disease, or more deaths than usual. Null: none.
    healthNotes: text("health_notes"),
    // The slaughtering site's FSA approval number on the day.
    siteApprovalNumber: text("site_approval_number"),
    personId: uuid("person_id").references(() => slaughterPeople.id),
    deviceId: uuid("device_id").references(() => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("slaughter_sources_one_per_day_uq").on(t.slaughterDayId).where(sql`${t.isCurrent}`),
    check(
      "slaughter_sources_other_farm",
      sql`${t.ownBirds} or (${t.siteApprovalNumber} is not null and ${t.cph} is not null and ${t.address} is not null and ${t.producerName} is not null and ${t.producerPhone} is not null and ${t.vetPractice} is not null)`,
    ),
    check("slaughter_sources_age", sql`${t.ageWeeks} between 1 and 200`),
    check("slaughter_sources_birds_set", sql`${t.birdsSet} is null or ${t.birdsSet} between 1 and 100000`),
    check("slaughter_sources_medicines", sql`(${t.medicines} is null) = (${t.withdrawalEnded} is null)`),
    check("slaughter_sources_salmonella", sql`${t.salmonella} in ('negative', 'positive', 'not_tested') and (${t.salmonella} = 'not_tested') = (${t.salmonellaTestedOn} is null)`),
    correctionComplete("slaughter_sources_correction_complete", t),
  ],
);

/** Food safety record: one bird through evisceration, whole, part rejected or rejected. */
export const evisceratedBirds = pgTable(
  "eviscerated_birds",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: uuid("slaughter_day_id")
      .notNull()
      .references(() => slaughterDays.id),
    doneAt: timestamp("done_at", { withTimezone: true }).notNull(),
    // What was rejected, if anything. A bird with only parts rejected carries on to the clean room.
    outcome: text("outcome").$type<"complete" | "partial" | "rejected">().notNull(),
    parts: jsonb("parts").$type<string[]>(),
    unfitReason: unfitReasonEnum("unfit_reason"),
    wasteClass: integer("waste_class"),
    vetInstructed: boolean("vet_instructed"),
    personId: uuid("person_id")
      .notNull()
      .references(() => slaughterPeople.id),
    deviceId: uuid("device_id").references(() => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("eviscerated_birds_day_idx").on(t.slaughterDayId, t.doneAt),
    check("eviscerated_birds_outcome", sql`${t.outcome} in ('complete', 'partial', 'rejected') and (${t.outcome} = 'partial') = (${t.parts} is not null)`),
    check("eviscerated_birds_reject", sql`(${t.outcome} = 'complete') = (${t.unfitReason} is null) and (${t.unfitReason} is null) = (${t.wasteClass} is null) and (${t.wasteClass} is null or ${t.wasteClass} in (2, 3))`),
    correctionComplete("eviscerated_birds_correction_complete", t),
  ],
);

/** Food safety record: someone at evisceration, or the slaughter-man, changed their knife, and why. The cause says which. */
export const knifeChanges = pgTable(
  "knife_changes",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: uuid("slaughter_day_id")
      .notNull()
      .references(() => slaughterDays.id),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull(),
    cause: text("cause").$type<"five_birds" | "reject" | "early" | "fifty_birds" | "contaminated">().notNull(),
    personId: uuid("person_id")
      .notNull()
      .references(() => slaughterPeople.id),
    deviceId: uuid("device_id").references(() => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("knife_changes_day_idx").on(t.slaughterDayId, t.changedAt),
    check("knife_changes_cause", sql`${t.cause} in ('five_birds', 'reject', 'early', 'fifty_birds', 'contaminated')`),
    correctionComplete("knife_changes_correction_complete", t),
  ],
);

/** Food safety record: one bird put on a cooling rack in the pre-chill room. The rack going into the chiller is a chill_entries row with the same rack number. */
export const rackedBirds = pgTable(
  "racked_birds",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: uuid("slaughter_day_id")
      .notNull()
      .references(() => slaughterDays.id),
    rack: integer("rack").notNull(),
    rackedAt: timestamp("racked_at", { withTimezone: true }).notNull(),
    personId: uuid("person_id").references(() => slaughterPeople.id),
    deviceId: uuid("device_id").references(() => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("racked_birds_day_idx").on(t.slaughterDayId, t.rack),
    check("racked_birds_rack_range", sql`${t.rack} between 1 and 200`),
    correctionComplete("racked_birds_correction_complete", t),
  ],
);

/** Food safety record: the pre-chill room's temperature. Monitored only, so there is no limit. */
export const roomReadings = pgTable(
  "room_readings",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: uuid("slaughter_day_id")
      .notNull()
      .references(() => slaughterDays.id),
    readAt: timestamp("read_at", { withTimezone: true }).notNull(),
    temperatureC: numeric("temperature_c", { precision: 4, scale: 1, mode: "number" }).notNull(),
    personId: uuid("person_id").references(() => slaughterPeople.id),
    deviceId: uuid("device_id").references(() => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("room_readings_day_idx").on(t.slaughterDayId, t.readAt),
    check("room_readings_range", sql`${t.temperatureC} between -30 and 60`),
    correctionComplete("room_readings_correction_complete", t),
  ],
);

/** Food safety record: the scald tank's water, taken with a probe at the start and every 30 minutes. */
export const scaldChecks = pgTable(
  "scald_checks",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: uuid("slaughter_day_id")
      .notNull()
      .references(() => slaughterDays.id),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
    temperatureC: numeric("temperature_c", { precision: 4, scale: 1, mode: "number" }).notNull(),
    personId: uuid("person_id").references(() => slaughterPeople.id),
    deviceId: uuid("device_id").references(() => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("scald_checks_day_idx").on(t.slaughterDayId, t.checkedAt),
    check("scald_checks_range", sql`${t.temperatureC} between 0 and 100`),
    correctionComplete("scald_checks_correction_complete", t),
  ],
);

/** Food safety record: a bird's own temperature, taken with a probe. */
export const birdProbes = pgTable(
  "bird_probes",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: uuid("slaughter_day_id")
      .notNull()
      .references(() => slaughterDays.id),
    // Why it was taken. "chiller": the chiller read above 4 °C after it had cooled.
    stage: text("stage").notNull(),
    probedAt: timestamp("probed_at", { withTimezone: true }).notNull(),
    temperatureC: numeric("temperature_c", { precision: 4, scale: 1, mode: "number" }).notNull(),
    personId: uuid("person_id").references(() => slaughterPeople.id),
    deviceId: uuid("device_id").references(() => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("bird_probes_day_idx").on(t.slaughterDayId, t.probedAt),
    check("bird_probes_range", sql`${t.temperatureC} between -30 and 60`),
    correctionComplete("bird_probes_correction_complete", t),
  ],
);
