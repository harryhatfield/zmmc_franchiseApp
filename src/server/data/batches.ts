import { and, asc, eq, getTableColumns, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { batches, broods, farms, mortalityEntries, seasons } from "@/db/schema";
import { isGrowOutWeeks, targetSlaughterWeekFor } from "@/lib/flock";
import { type Actor, canViewSeason } from "../permissions";
import { NotFoundError, ValidationError } from "./errors";
import { resolveFarmScope } from "./scope";
import { getSeasonForRecords } from "./seasons";

export type BatchStage = (typeof batches.$inferSelect)["stage"];

/** Batches for a farm, optionally one season or brood. farm_staff only see batches in the active season. */
export async function listBatches(
  db: Db,
  actor: Actor,
  opts: { farmId?: string; seasonId?: string; broodId?: string } = {},
) {
  const scoped = await resolveFarmScope(db, actor, opts.farmId, { entity: "batch" });
  const conditions = [eq(batches.farmId, scoped)];
  if (opts.seasonId) conditions.push(eq(batches.seasonId, opts.seasonId));
  if (opts.broodId) conditions.push(eq(batches.broodId, opts.broodId));
  if (actor.role === "farm_staff") conditions.push(eq(seasons.status, "active"));

  return db
    .select(getTableColumns(batches))
    .from(batches)
    .innerJoin(seasons, eq(seasons.id, batches.seasonId))
    .where(and(...conditions))
    .orderBy(asc(batches.arrivalDate), asc(batches.code));
}

async function loadBatch(db: Db, batchId: string) {
  const [batch] = await db.select().from(batches).where(eq(batches.id, batchId));
  if (!batch) throw new NotFoundError("Batch not found.");
  return batch;
}

/** One batch with its brood, season, the farm's slaughter weekday and the batch's deaths. */
export async function getBatch(db: Db, actor: Actor, batchId: string) {
  const batch = await loadBatch(db, batchId);
  await resolveFarmScope(db, actor, batch.farmId, { entity: "batch", entityId: batch.id });
  const [row] = await db
    .select({ season: seasons, brood: broods, slaughterWeekday: farms.slaughterWeekday })
    .from(seasons)
    .innerJoin(broods, eq(broods.id, batch.broodId))
    .innerJoin(farms, eq(farms.id, batch.farmId))
    .where(eq(seasons.id, batch.seasonId));
  if (!row || !canViewSeason(actor, row.season)) throw new NotFoundError("Batch not found.");
  const [{ deaths }] = await db
    .select({ deaths: sql<number>`coalesce(sum(${mortalityEntries.count}), 0)::int` })
    .from(mortalityEntries)
    .where(and(eq(mortalityEntries.batchId, batch.id), eq(mortalityEntries.isCurrent, true)));
  return { batch, ...row, deaths: Number(deaths) };
}

export type UpdateBatchInput = {
  batchId: string;
  stage: Exclude<BatchStage, "brooder">;
  /** Slaughter age in weeks (9 to 12). The target slaughter week follows from the arrival date. */
  growOutWeeks: number;
  notes?: string | null;
};

/** Set a batch's stage, slaughter age and notes. */
export async function updateBatch(db: Db, actor: Actor, input: UpdateBatchInput) {
  const batch = await loadBatch(db, input.batchId);
  const season = await getSeasonForRecords(db, actor, batch.seasonId, {
    entity: "batch",
    entityId: batch.id,
    action: "farm_data.update",
  });
  if (season.farmId !== batch.farmId) throw new NotFoundError("Batch not found.");
  if (!isGrowOutWeeks(input.growOutWeeks)) {
    throw new ValidationError("Choose a slaughter age of 9, 10, 11 or 12 weeks.");
  }

  const [updated] = await db
    .update(batches)
    .set({
      stage: input.stage,
      growOutWeeks: input.growOutWeeks,
      targetSlaughterWeek: batch.arrivalDate ? targetSlaughterWeekFor(batch.arrivalDate, input.growOutWeeks) : null,
      notes: input.notes?.trim() || null,
    })
    .where(eq(batches.id, batch.id))
    .returning();
  return updated;
}
