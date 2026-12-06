import { and, asc, eq, getTableColumns } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { mortalityEntries, seasons, batches } from "@/db/schema";
import type { Actor } from "../permissions";
import { resolveFarmScope } from "./scope";

/** Current (uncorrected) mortality entries for a batch on a farm. */
export async function listMortality(db: Db, actor: Actor, opts: { batchId: string; farmId?: string }) {
  const scoped = await resolveFarmScope(db, actor, opts.farmId, { entity: "mortality_entry" });
  const conditions = [
    eq(mortalityEntries.farmId, scoped),
    eq(mortalityEntries.batchId, opts.batchId),
    eq(mortalityEntries.isCurrent, true),
  ];
  if (actor.role === "farm_staff") conditions.push(eq(seasons.status, "active"));

  return db
    .select(getTableColumns(mortalityEntries))
    .from(mortalityEntries)
    .innerJoin(batches, eq(batches.id, mortalityEntries.batchId))
    .innerJoin(seasons, eq(seasons.id, batches.seasonId))
    .where(and(...conditions))
    .orderBy(asc(mortalityEntries.date));
}
