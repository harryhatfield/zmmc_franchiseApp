import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { unfitReasonEnum } from "./enums";
import { farms } from "./farms";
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
// Food safety records: never hard deleted. An entry made in error is marked not current,
// with who, when and why. Ids are made on the phone, so a resend is stored once.
const correction = () => ({
  isCurrent: boolean("is_current").notNull().default(true),
  correctedBy: text("corrected_by").references(() => users.id),
  correctedAt: timestamp("corrected_at", { withTimezone: true }),
  correctionReason: text("correction_reason"),
});
const correctionComplete = (name: string, t: { isCurrent: unknown; correctedBy: unknown; correctedAt: unknown; correctionReason: unknown }) =>
  check(name, sql`${t.isCurrent} or (${t.correctedBy} is not null and ${t.correctedAt} is not null and ${t.correctionReason} is not null)`);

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
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("slaughter_birds_farm_id_idx").on(t.farmId),
    index("slaughter_birds_day_idx").on(t.slaughterDayId, t.slaughteredAt),
    check("slaughter_birds_unfit_has_reason", sql`${t.fit} = (${t.unfitReason} is null)`),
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
    ...correction(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("chill_entries_day_idx").on(t.slaughterDayId),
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
