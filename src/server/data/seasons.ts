import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { seasons } from "@/db/schema";
import type { Actor } from "../permissions";
import { resolveFarmScope } from "./scope";

/** Seasons for a farm. farm_staff only see the active season. */
export async function listSeasons(db: Db, actor: Actor, farmId?: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "season" });
  const where =
    actor.role === "farm_staff"
      ? and(eq(seasons.farmId, scoped), eq(seasons.status, "active"))
      : eq(seasons.farmId, scoped);
  return db.select().from(seasons).where(where).orderBy(desc(seasons.year), desc(seasons.createdAt));
}
