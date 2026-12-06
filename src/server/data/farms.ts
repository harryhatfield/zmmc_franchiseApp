import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { farms } from "@/db/schema";
import { type Actor, isZmmcRole } from "../permissions";
import { NotFoundError } from "./errors";
import { resolveFarmScope } from "./scope";

/** Farm directory. ZMMC staff get every farm, farm users get only their own. */
export async function listFarms(db: Db, actor: Actor) {
  if (isZmmcRole(actor.role)) {
    return db.select().from(farms).orderBy(asc(farms.name));
  }
  if (!actor.farmId) return [];
  return db.select().from(farms).where(eq(farms.id, actor.farmId));
}

export async function getFarm(db: Db, actor: Actor, farmId: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "farm", entityId: farmId });
  const [farm] = await db.select().from(farms).where(eq(farms.id, scoped));
  if (!farm) throw new NotFoundError("Farm not found.");
  return farm;
}
