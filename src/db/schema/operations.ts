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
import { batchStageEnum, breedEnum, broodStatusEnum, mortalityCauseEnum, seasonStatusEnum } from "./enums";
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
    // Season plan (empty until saved; the planner shows defaults). See src/lib/planner.ts.
    planTargetBirds: integer("plan_target_birds"),
    planMortalityBps: integer("plan_mortality_bps"),
    planChicksPerDelivery: integer("plan_chicks_per_delivery"),
    planFirstDelivery: date("plan_first_delivery"),
    planGrowOutWeeks: integer("plan_grow_out_weeks").array(),
    planFinishBy: date("plan_finish_by"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("seasons_farm_id_idx").on(t.farmId),
    uniqueIndex("seasons_farm_year_name_uq").on(t.farmId, t.year, t.name),
    // One current season per farm.
    uniqueIndex("seasons_one_active_per_farm_uq").on(t.farmId).where(sql`${t.status} = 'active'`),
    check("seasons_dates_ordered", sql`${t.endDate} is null or ${t.startDate} is null or ${t.endDate} >= ${t.startDate}`),
    check("seasons_plan_target_range", sql`${t.planTargetBirds} is null or ${t.planTargetBirds} between 1 and 200000`),
    check("seasons_plan_mortality_range", sql`${t.planMortalityBps} is null or ${t.planMortalityBps} between 0 and 5000`),
    check("seasons_plan_chicks_range", sql`${t.planChicksPerDelivery} is null or ${t.planChicksPerDelivery} between 1 and 20000`),
  ],
);

/**
 * A brood is one chick delivery to a farm (for 2027: 660 chicks every two weeks,
 * two batches of 300 plus a 10% over order). The chicks brood together, then the
 * brood is split into its batches, which go out to pasture.
 * Mortality during brooding is recorded against the brood; after the split, against a batch.
 */
export const broods = pgTable(
  "broods",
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
    chicksDelivered: integer("chicks_delivered").notNull(),
    arrivalDate: date("arrival_date").notNull(),
    broodingDays: integer("brooding_days").notNull().default(14),
    status: broodStatusEnum("status").notNull().default("brooding"),
    splitDate: date("split_date"),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("broods_farm_id_idx").on(t.farmId),
    index("broods_season_id_idx").on(t.seasonId),
    uniqueIndex("broods_farm_code_uq").on(t.farmId, t.code),
    check("broods_chicks_delivered_positive", sql`${t.chicksDelivered} > 0`),
    check("broods_brooding_days_range", sql`${t.broodingDays} between 1 and 42`),
    check(
      "broods_split_date_matches_status",
      sql`(${t.status} = 'split') = (${t.splitDate} is not null)`,
    ),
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
    // The brood this batch was split from.
    broodId: uuid("brood_id")
      .notNull()
      .references(() => broods.id),
    code: text("code").notNull(),
    breed: breedEnum("breed").notNull(),
    // Birds moved into this batch at the split (300 target plus over order).
    chicksPlaced: integer("chicks_placed").notNull(),
    arrivalDate: date("arrival_date"),
    // Slaughter age in weeks from arrival (9, 10, 11 or 12). Sets the target slaughter week.
    growOutWeeks: integer("grow_out_weeks").notNull(),
    // ISO week start date (Monday) of the target slaughter week: arrival plus grow-out weeks.
    targetSlaughterWeek: date("target_slaughter_week"),
    stage: batchStageEnum("stage").notNull().default("pasture"),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("batches_farm_id_idx").on(t.farmId),
    index("batches_season_id_idx").on(t.seasonId),
    index("batches_brood_id_idx").on(t.broodId),
    uniqueIndex("batches_farm_code_uq").on(t.farmId, t.code),
    check("batches_chicks_placed_positive", sql`${t.chicksPlaced} > 0`),
    check("batches_grow_out_weeks_range", sql`${t.growOutWeeks} between 1 and 26`),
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
    // Every entry belongs to a brood. batch_id is null while the brood is brooding,
    // and set once the birds are in their batches.
    broodId: uuid("brood_id")
      .notNull()
      .references(() => broods.id),
    batchId: uuid("batch_id").references(() => batches.id),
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
    index("mortality_brood_date_idx").on(t.broodId, t.date),
    check("mortality_count_non_negative", sql`${t.count} >= 0`),
    check(
      "mortality_correction_complete",
      sql`${t.supersedesId} is null or (${t.correctedBy} is not null and ${t.correctedAt} is not null and ${t.correctionReason} is not null)`,
    ),
  ],
);
