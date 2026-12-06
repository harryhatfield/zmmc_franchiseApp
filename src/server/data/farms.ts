import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { farms } from "@/db/schema";
import { type Actor, canManageFarmSettings, isZmmcRole } from "../permissions";
import { ForbiddenError, NotFoundError, ValidationError } from "./errors";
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

/** Farm operating settings: the farm owner or ZMMC staff. */
export async function updateFarmSettings(
  db: Db,
  actor: Actor,
  input: { farmId?: string; slaughterWeekday: number },
) {
  const scoped = await resolveFarmScope(db, actor, input.farmId, {
    entity: "farm",
    entityId: input.farmId,
    action: "farm_data.update",
  });
  if (!canManageFarmSettings(actor, scoped)) throw new ForbiddenError("Only the farm owner or ZMMC can change farm settings.");
  if (!Number.isInteger(input.slaughterWeekday) || input.slaughterWeekday < 1 || input.slaughterWeekday > 7) {
    throw new ValidationError("Choose a slaughter day.");
  }
  const [farm] = await db
    .update(farms)
    .set({ slaughterWeekday: input.slaughterWeekday })
    .where(eq(farms.id, scoped))
    .returning();
  if (!farm) throw new NotFoundError("Farm not found.");
  return farm;
}
