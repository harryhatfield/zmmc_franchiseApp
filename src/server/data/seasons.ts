import { and, desc, eq, ne } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { seasons } from "@/db/schema";
import { type Actor, canEnterSeasonRecords, canManageSeasons, canViewSeason } from "../permissions";
import { ForbiddenError, NotFoundError, ValidationError, isUniqueViolation } from "./errors";
import { PLAN_DEFAULTS, type PlanInput, defaultFirstDelivery, planInputError } from "@/lib/planner";
import { resolveFarmScope } from "./scope";

export type Season = typeof seasons.$inferSelect;
export type SeasonStatus = Season["status"];

/** Seasons for a farm. farm_staff only see the active season. */
export async function listSeasons(db: Db, actor: Actor, farmId?: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "season" });
  const where =
    actor.role === "farm_staff"
      ? and(eq(seasons.farmId, scoped), eq(seasons.status, "active"))
      : eq(seasons.farmId, scoped);
  return db.select().from(seasons).where(where).orderBy(desc(seasons.year), desc(seasons.createdAt));
}

/** The farm's current (active) season, if any. */
export async function getCurrentSeason(db: Db, actor: Actor, farmId?: string): Promise<Season | null> {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "season" });
  const [season] = await db
    .select()
    .from(seasons)
    .where(and(eq(seasons.farmId, scoped), eq(seasons.status, "active")));
  return season ?? null;
}

async function loadSeason(db: Db, seasonId: string): Promise<Season> {
  const [season] = await db.select().from(seasons).where(eq(seasons.id, seasonId));
  if (!season) throw new NotFoundError("Season not found.");
  return season;
}

/** One season, checked against the actor's farm and role. */
export async function getSeason(db: Db, actor: Actor, seasonId: string): Promise<Season> {
  const season = await loadSeason(db, seasonId);
  await resolveFarmScope(db, actor, season.farmId, { entity: "season", entityId: season.id });
  if (!canViewSeason(actor, season)) throw new NotFoundError("Season not found.");
  return season;
}

/**
 * A season the actor may enter records into (broods, batches, mortality).
 * Writes the ZMMC audit row with `action`.
 */
export async function getSeasonForRecords(
  db: Db,
  actor: Actor,
  seasonId: string,
  audit: { entity: string; entityId?: string; action: string },
): Promise<Season> {
  const season = await loadSeason(db, seasonId);
  await resolveFarmScope(db, actor, season.farmId, audit);
  if (!canViewSeason(actor, season)) throw new NotFoundError("Season not found.");
  if (season.status === "closed") throw new ValidationError("This season is closed and can no longer be changed.");
  if (!canEnterSeasonRecords(actor, season)) throw new ForbiddenError();
  return season;
}

export type CreateSeasonInput = {
  farmId?: string;
  year: number;
  name: string;
  startDate?: string | null;
  endDate?: string | null;
  makeCurrent?: boolean;
};

export async function createSeason(db: Db, actor: Actor, input: CreateSeasonInput): Promise<Season> {
  const farmId = await resolveFarmScope(db, actor, input.farmId, { entity: "season", action: "farm_data.create" });
  if (!canManageSeasons(actor, farmId)) throw new ForbiddenError("Only the farm owner or ZMMC can create seasons.");

  if (input.makeCurrent) {
    const [current] = await db
      .select({ id: seasons.id, name: seasons.name })
      .from(seasons)
      .where(and(eq(seasons.farmId, farmId), eq(seasons.status, "active")));
    if (current) throw new ValidationError(`Close the current season (${current.name}) before starting another.`);
  }

  try {
    const [season] = await db
      .insert(seasons)
      .values({
        farmId,
        year: input.year,
        name: input.name.trim(),
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        status: input.makeCurrent ? "active" : "planning",
        createdBy: actor.userId,
      })
      .returning();
    return season;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ValidationError("This farm already has a season with that year and name, or already has a current season.");
    }
    throw error;
  }
}

const ALLOWED_TRANSITIONS: Record<SeasonStatus, SeasonStatus[]> = {
  planning: ["active", "closed"],
  active: ["closed"],
  closed: [],
};

/** Make a season current, or close it. A closed season is read-only for good. */
export async function setSeasonStatus(
  db: Db,
  actor: Actor,
  input: { seasonId: string; status: SeasonStatus },
): Promise<Season> {
  const season = await loadSeason(db, input.seasonId);
  await resolveFarmScope(db, actor, season.farmId, {
    entity: "season",
    entityId: season.id,
    action: "farm_data.update",
  });
  if (!canManageSeasons(actor, season.farmId)) throw new ForbiddenError("Only the farm owner or ZMMC can change a season.");
  if (!ALLOWED_TRANSITIONS[season.status].includes(input.status)) {
    throw new ValidationError(
      season.status === "closed" ? "This season is closed and can no longer be changed." : "That change is not allowed.",
    );
  }

  if (input.status === "active") {
    const [current] = await db
      .select({ name: seasons.name })
      .from(seasons)
      .where(and(eq(seasons.farmId, season.farmId), eq(seasons.status, "active"), ne(seasons.id, season.id)));
    if (current) throw new ValidationError(`Close the current season (${current.name}) first.`);
  }

  try {
    const [updated] = await db
      .update(seasons)
      .set({ status: input.status })
      .where(and(eq(seasons.id, season.id), eq(seasons.status, season.status)))
      .returning();
    if (!updated) throw new ValidationError("The season changed while you were editing it. Reload and try again.");
    return updated;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("This farm already has a current season.");
    throw error;
  }
}

/** The season's plan, with the planner defaults for anything not saved yet. */
export function seasonPlanInput(season: Season, firstArrival?: string | null): PlanInput & { saved: boolean } {
  const weeks = season.planGrowOutWeeks;
  return {
    saved: season.planTargetBirds !== null,
    targetBirds: season.planTargetBirds ?? PLAN_DEFAULTS.targetBirds,
    mortalityBps: season.planMortalityBps ?? PLAN_DEFAULTS.mortalityBps,
    chicksPerDelivery: season.planChicksPerDelivery ?? PLAN_DEFAULTS.chicksPerDelivery,
    firstDelivery: season.planFirstDelivery ?? firstArrival ?? defaultFirstDelivery(season.year),
    growOutWeeks: weeks && weeks.length === 2 ? [weeks[0], weeks[1]] : [...PLAN_DEFAULTS.growOutWeeks],
    finishBy: season.planFinishBy,
  };
}

/** Save the season plan. The farm owner or ZMMC, while the season is not closed. */
export async function updateSeasonPlan(
  db: Db,
  actor: Actor,
  input: PlanInput & { seasonId: string },
): Promise<Season> {
  const season = await loadSeason(db, input.seasonId);
  await resolveFarmScope(db, actor, season.farmId, { entity: "season", entityId: season.id, action: "farm_data.update" });
  if (!canManageSeasons(actor, season.farmId)) throw new ForbiddenError("Only the farm owner or ZMMC can change the season plan.");
  if (season.status === "closed") throw new ValidationError("This season is closed and can no longer be changed.");
  const problem = planInputError(input);
  if (problem) throw new ValidationError(problem);
  const [updated] = await db
    .update(seasons)
    .set({
      planTargetBirds: input.targetBirds,
      planMortalityBps: input.mortalityBps,
      planChicksPerDelivery: input.chicksPerDelivery,
      planFirstDelivery: input.firstDelivery,
      planGrowOutWeeks: [...input.growOutWeeks],
      planFinishBy: input.finishBy,
    })
    .where(and(eq(seasons.id, season.id), ne(seasons.status, "closed")))
    .returning();
  if (!updated) throw new ValidationError("This season is closed and can no longer be changed.");
  return updated;
}
