import type { Db } from "@/db/connect";
import { auditLog } from "@/db/schema";
import { type Actor, canAccessFarm, isZmmcRole } from "../permissions";
import { ForbiddenError } from "./errors";

/**
 * Resolves the farm a query may touch.
 *
 * - Farm users are always pinned to their own farm. Asking for another farm throws.
 * - ZMMC staff must name a farm, and each access is written to audit_log. When a ZMMC
 *   user is viewing a farm's portal ("view as farmer portal"), their actor carries that
 *   farm's id, which counts as naming it.
 *
 * Every farm-owned read and write in src/server/data goes through this.
 */
export async function resolveFarmScope(
  db: Db,
  actor: Actor,
  requestedFarmId: string | undefined,
  audit: { entity: string; entityId?: string; action?: string },
): Promise<string> {
  if (isZmmcRole(actor.role)) {
    requestedFarmId ??= actor.farmId ?? undefined;
    if (!requestedFarmId) throw new ForbiddenError("A farm must be chosen.");
    await db.insert(auditLog).values({
      actorId: actor.userId,
      action: audit.action ?? "farm_data.view",
      entity: audit.entity,
      entityId: audit.entityId ?? null,
      farmId: requestedFarmId,
    });
    return requestedFarmId;
  }

  if (!actor.farmId) throw new ForbiddenError("Your account is not linked to a farm.");
  if (requestedFarmId !== undefined && !canAccessFarm(actor, requestedFarmId)) {
    throw new ForbiddenError();
  }
  return actor.farmId;
}
