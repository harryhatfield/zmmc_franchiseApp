import { and, asc, eq, getTableColumns } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { batches, seasons } from "@/db/schema";
import type { Actor } from "../permissions";
import { resolveFarmScope } from "./scope";

/** Batches for a farm, optionally one season. farm_staff only see batches in the active season. */
export async function listBatches(db: Db, actor: Actor, opts: { farmId?: string; seasonId?: string } = {}) {
  const scoped = await resolveFarmScope(db, actor, opts.farmId, { entity: "batch" });
  const conditions = [eq(batches.farmId, scoped)];
  if (opts.seasonId) conditions.push(eq(batches.seasonId, opts.seasonId));
  if (actor.role === "farm_staff") conditions.push(eq(seasons.status, "active"));

  return db
    .select(getTableColumns(batches))
    .from(batches)
    .innerJoin(seasons, eq(seasons.id, batches.seasonId))
    .where(and(...conditions))
    .orderBy(asc(batches.arrivalDate), asc(batches.code));
}
