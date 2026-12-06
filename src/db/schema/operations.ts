import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { batchStageEnum, breedEnum, mortalityCauseEnum, seasonStatusEnum } from "./enums";
import { farms } from "./farms";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const createdBy = () =>
  text("created_by")
    .notNull()
    .references(() => users.id);

export const seasons = pgTable(
  "seasons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id),
    year: integer("year").notNull(),
    name: text("name").notNull(),
    startDate: date("start_date"),
    endDate: date("end_date"),
    status: seasonStatusEnum("status").notNull().default("planning"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("seasons_farm_id_idx").on(t.farmId),
    uniqueIndex("seasons_farm_year_name_uq").on(t.farmId, t.year, t.name),
  ],
);

export const batches = pgTable(
  "batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => seasons.id),
    code: text("code").notNull(),
    breed: breedEnum("breed").notNull(),
    // Default chick set is 600.
    chicksPlaced: integer("chicks_placed").notNull().default(600),
    arrivalDate: date("arrival_date"),
    // ISO week start date (Monday) of the target slaughter week.
    targetSlaughterWeek: date("target_slaughter_week"),
    stage: batchStageEnum("stage").notNull().default("brooder"),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("batches_farm_id_idx").on(t.farmId),
    index("batches_season_id_idx").on(t.seasonId),
    uniqueIndex("batches_farm_code_uq").on(t.farmId, t.code),
    check("batches_chicks_placed_positive", sql`${t.chicksPlaced} > 0`),
  ],
);

/**
 * Food safety record: never hard deleted. A correction inserts a new row with
 * `supersedes_id` pointing at the row it replaces, and marks the old row
 * `is_current = false`.
 */
export const mortalityEntries = pgTable(
  "mortality_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => batches.id),
    date: date("date").notNull(),
    count: integer("count").notNull(),
    cause: mortalityCauseEnum("cause").notNull(),
    notes: text("notes"),
    isCurrent: boolean("is_current").notNull().default(true),
    supersedesId: uuid("supersedes_id"),
    correctedBy: text("corrected_by").references(() => users.id),
    correctedAt: timestamp("corrected_at", { withTimezone: true }),
    correctionReason: text("correction_reason"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("mortality_farm_id_idx").on(t.farmId),
    index("mortality_batch_date_idx").on(t.batchId, t.date),
    check("mortality_count_non_negative", sql`${t.count} >= 0`),
    check(
      "mortality_correction_complete",
      sql`${t.supersedesId} is null or (${t.correctedBy} is not null and ${t.correctedAt} is not null and ${t.correctionReason} is not null)`,
    ),
  ],
);
