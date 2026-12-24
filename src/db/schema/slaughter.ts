import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, numeric, pgTable, type AnyPgColumn, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { unfitReasonEnum } from "./enums";
import { farms } from "./farms";
import { coneFills, farmDevices, slaughterPeople } from "./assist";
import { correction, correctionComplete } from "./corrections";
import { batches, seasons } from "./operations";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const createdBy = () =>
  text("created_by")
    .notNull()
    .references(() => users.id);
const farmId = () =>
  uuid("farm_id")
    .notNull()
    .references(() => farms.id);
const slaughterDayId = () =>
  uuid("slaughter_day_id")
    .notNull()
    .references(() => slaughterDays.id);
/** A day birds from a batch are slaughtered. Its cold chain record hangs off it. */
export const slaughterDays = pgTable(
  "slaughter_days",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => seasons.id),
    batchId: uuid("batch_id").references(() => batches.id),
    date: date("date").notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    finishedBy: text("finished_by").references(() => users.id),
    // From Slaughter Assist: who finished, and why the bird count did not add up, if it did not.
    finishedPersonId: uuid("finished_person_id").references((): AnyPgColumn => slaughterPeople.id),
    finishNote: text("finish_note"),
    // The clean room's close, once every bird is in the chiller. The note says why the counts did not agree, if they did not.
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedPersonId: uuid("closed_person_id").references((): AnyPgColumn => slaughterPeople.id),
    closeNote: text("close_note"),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("slaughter_days_farm_id_idx").on(t.farmId),
    index("slaughter_days_season_id_idx").on(t.seasonId),
    uniqueIndex("slaughter_days_farm_date_uq").on(t.farmId, t.date),
  ],
);

/** One bird through slaughter, fit or unfit for consumption. */
export const slaughterBirds = pgTable(
  "slaughter_birds",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: slaughterDayId(),
    slaughteredAt: timestamp("slaughtered_at", { withTimezone: true }).notNull(),
    fit: boolean("fit").notNull().default(true),
    unfitReason: unfitReasonEnum("unfit_reason"),
    unfitNote: text("unfit_note"),
    // From Slaughter Assist (empty for birds tapped on the Slaughter page). slaughtered_at is the neck cut.
    coneFillId: uuid("cone_fill_id").references((): AnyPgColumn => coneFills.id),
    bledOutAt: timestamp("bled_out_at", { withTimezone: true }),
    // Animal by-product class of a rejected bird: 2 (signs of disease, or the FSA vet's instruction) or 3.
    wasteClass: integer("waste_class"),
    vetInstructed: boolean("vet_instructed"),
    personId: uuid("person_id").references((): AnyPgColumn => slaughterPeople.id),
    deviceId: uuid("device_id").references((): AnyPgColumn => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("slaughter_birds_farm_id_idx").on(t.farmId),
    index("slaughter_birds_day_idx").on(t.slaughterDayId, t.slaughteredAt),
    check("slaughter_birds_unfit_has_reason", sql`${t.fit} = (${t.unfitReason} is null)`),
    // One current bird per cone filling, whichever iPad took it out.
    uniqueIndex("slaughter_birds_one_per_fill_uq").on(t.coneFillId).where(sql`${t.isCurrent}`),
    check("slaughter_birds_bled_90_seconds", sql`${t.bledOutAt} is null or ${t.bledOutAt} >= ${t.slaughteredAt} + interval '90 seconds'`),
    check("slaughter_birds_waste_class", sql`${t.wasteClass} is null or (${t.wasteClass} in (2, 3) and not ${t.fit})`),
    correctionComplete("slaughter_birds_correction_complete", t),
  ],
);

/** Birds put into the fridge, and when: the cold chain from slaughter to chill. */
export const chillEntries = pgTable(
  "chill_entries",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: slaughterDayId(),
    birds: integer("birds").notNull(),
    chilledAt: timestamp("chilled_at", { withTimezone: true }).notNull(),
    // From Slaughter Assist: a cooling rack leaving the pre-chill room. Empty when typed on the Slaughter page.
    rack: integer("rack"),
    personId: uuid("person_id").references((): AnyPgColumn => slaughterPeople.id),
    deviceId: uuid("device_id").references((): AnyPgColumn => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("chill_entries_day_idx").on(t.slaughterDayId),
    // A rack goes in once, whichever iPad said so.
    uniqueIndex("chill_entries_one_per_rack_uq").on(t.slaughterDayId, t.rack).where(sql`${t.isCurrent}`),
    check("chill_entries_birds_range", sql`${t.birds} between 1 and 5000`),
    correctionComplete("chill_entries_correction_complete", t),
  ],
);

/** A fridge temperature reading, in °C to one decimal place. */
export const fridgeReadings = pgTable(
  "fridge_readings",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    slaughterDayId: slaughterDayId(),
    readAt: timestamp("read_at", { withTimezone: true }).notNull(),
    temperatureC: numeric("temperature_c", { precision: 4, scale: 1, mode: "number" }).notNull(),
    note: text("note"),
    // Set when the reading was at or above the limit after the fridge had got below it.
    alertSentAt: timestamp("alert_sent_at", { withTimezone: true }),
    // From Slaughter Assist.
    personId: uuid("person_id").references((): AnyPgColumn => slaughterPeople.id),
    deviceId: uuid("device_id").references((): AnyPgColumn => farmDevices.id),
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("fridge_readings_day_idx").on(t.slaughterDayId, t.readAt),
    check("fridge_readings_range", sql`${t.temperatureC} between -30 and 60`),
    correctionComplete("fridge_readings_correction_complete", t),
  ],
);
