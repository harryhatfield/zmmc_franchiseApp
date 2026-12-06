import { and, asc, eq, getTableColumns, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { batches, broods, mortalityEntries, seasons } from "@/db/schema";
import { isIsoDate } from "@/lib/dates";
import { birdsAvailableToSplit, isGrowOutWeeks, nextBatchNumbers, nextBroodCode, targetSlaughterWeekFor } from "@/lib/flock";
import { type Actor, canViewSeason } from "../permissions";
import { NotFoundError, ValidationError, isUniqueViolation } from "./errors";
import { resolveFarmScope } from "./scope";
import { getSeasonForRecords } from "./seasons";

export type Brood = typeof broods.$inferSelect;
export type Batch = typeof batches.$inferSelect;
export type Breed = Brood["breed"];

export const MAX_BATCHES_PER_BROOD = 4;
export const MAX_CHICKS_PER_BROOD = 20_000;

/** Current mortality totals: per brood while brooding (batch key null) and per batch after the split. */
async function mortalityTotals(db: Db, broodIds: string[]) {
  const brooding = new Map<string, number>();
  const perBatch = new Map<string, number>();
  if (broodIds.length === 0) return { brooding, perBatch };
  const rows = await db
    .select({
      broodId: mortalityEntries.broodId,
      batchId: mortalityEntries.batchId,
      deaths: sql<number>`coalesce(sum(${mortalityEntries.count}), 0)::int`,
    })
    .from(mortalityEntries)
    .where(and(inArray(mortalityEntries.broodId, broodIds), eq(mortalityEntries.isCurrent, true)))
    .groupBy(mortalityEntries.broodId, mortalityEntries.batchId);
  for (const r of rows) {
    if (r.batchId === null) brooding.set(r.broodId, Number(r.deaths));
    else perBatch.set(r.batchId, Number(r.deaths));
  }
  return { brooding, perBatch };
}

export type BatchWithDeaths = Batch & { ownDeaths: number };

export type BroodSummary = Brood & {
  /** In batch number order, each with the deaths recorded against it since the split. */
  batches: BatchWithDeaths[];
  broodingDeaths: number;
  batchDeaths: number;
};

/** Broods in a season with their batches and mortality totals. */
export async function listBroods(
  db: Db,
  actor: Actor,
  opts: { seasonId: string; farmId?: string },
): Promise<BroodSummary[]> {
  const farmId = await resolveFarmScope(db, actor, opts.farmId, { entity: "brood" });
  const conditions = [eq(broods.farmId, farmId), eq(broods.seasonId, opts.seasonId)];
  if (actor.role === "farm_staff") conditions.push(eq(seasons.status, "active"));

  const rows = await db
    .select(getTableColumns(broods))
    .from(broods)
    .innerJoin(seasons, eq(seasons.id, broods.seasonId))
    .where(and(...conditions))
    .orderBy(asc(broods.arrivalDate), asc(broods.code));
  return withDetails(db, farmId, rows);
}

async function withDetails(db: Db, farmId: string, rows: Brood[]): Promise<BroodSummary[]> {
  const ids = rows.map((b) => b.id);
  const [batchRows, totals] = await Promise.all([
    ids.length
      ? db
          .select()
          .from(batches)
          .where(and(eq(batches.farmId, farmId), inArray(batches.broodId, ids)))
          .orderBy(asc(batches.code))
      : Promise.resolve([] as Batch[]),
    mortalityTotals(db, ids),
  ]);
  return rows.map((b) => {
    const own = batchRows
      .filter((x) => x.broodId === b.id)
      .map((x) => ({ ...x, ownDeaths: totals.perBatch.get(x.id) ?? 0 }));
    return {
      ...b,
      batches: own,
      broodingDeaths: totals.brooding.get(b.id) ?? 0,
      batchDeaths: own.reduce((n, x) => n + x.ownDeaths, 0),
    };
  });
}

async function loadBrood(db: Db, broodId: string): Promise<Brood> {
  const [brood] = await db.select().from(broods).where(eq(broods.id, broodId));
  if (!brood) throw new NotFoundError("Brood not found.");
  return brood;
}

/** One brood with its season, batches and mortality totals. */
export async function getBrood(db: Db, actor: Actor, broodId: string) {
  const brood = await loadBrood(db, broodId);
  await resolveFarmScope(db, actor, brood.farmId, { entity: "brood", entityId: brood.id });
  const [season] = await db.select().from(seasons).where(eq(seasons.id, brood.seasonId));
  if (!season || !canViewSeason(actor, season)) throw new NotFoundError("Brood not found.");
  const [summary] = await withDetails(db, brood.farmId, [brood]);
  return { brood: summary, season };
}

export type CreateBroodInput = {
  seasonId: string;
  breed: Breed;
  chicksDelivered: number;
  arrivalDate: string;
  broodingDays: number;
  notes?: string | null;
};

function checkBroodNumbers(input: { chicksDelivered: number; broodingDays: number; arrivalDate: string }) {
  if (!Number.isInteger(input.chicksDelivered) || input.chicksDelivered < 1 || input.chicksDelivered > MAX_CHICKS_PER_BROOD) {
    throw new ValidationError(`Chicks delivered must be a whole number from 1 to ${MAX_CHICKS_PER_BROOD}.`);
  }
  if (!Number.isInteger(input.broodingDays) || input.broodingDays < 1 || input.broodingDays > 42) {
    throw new ValidationError("Brooding days must be from 1 to 42.");
  }
  if (!isIsoDate(input.arrivalDate)) throw new ValidationError("Enter a valid arrival date.");
}

/** Record a chick delivery. The brood code is numbered within the season year: 2027-01, 2027-02 ... */
export async function createBrood(db: Db, actor: Actor, input: CreateBroodInput): Promise<Brood> {
  checkBroodNumbers(input);
  const season = await getSeasonForRecords(db, actor, input.seasonId, { entity: "brood", action: "farm_data.create" });

  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await db.select({ code: broods.code }).from(broods).where(eq(broods.farmId, season.farmId));
    const code = nextBroodCode(season.year, existing.map((r) => r.code));
    try {
      const [brood] = await db
        .insert(broods)
        .values({
          farmId: season.farmId,
          seasonId: season.id,
          code,
          breed: input.breed,
          chicksDelivered: input.chicksDelivered,
          arrivalDate: input.arrivalDate,
          broodingDays: input.broodingDays,
          notes: input.notes?.trim() || null,
          createdBy: actor.userId,
        })
        .returning();
      return brood;
    } catch (error) {
      // Someone else took the code at the same moment: number again.
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new ValidationError("Could not number the brood. Please try again.");
}

async function getBroodForRecords(db: Db, actor: Actor, broodId: string, action: string) {
  const brood = await loadBrood(db, broodId);
  const season = await getSeasonForRecords(db, actor, brood.seasonId, { entity: "brood", entityId: brood.id, action });
  if (season.farmId !== brood.farmId) throw new NotFoundError("Brood not found.");
  return { brood, season };
}

export type UpdateBroodInput = Omit<CreateBroodInput, "seasonId"> & { broodId: string };

/** Correct a brood's delivery details. Only while it is still brooding. */
export async function updateBrood(db: Db, actor: Actor, input: UpdateBroodInput): Promise<Brood> {
  checkBroodNumbers(input);
  const { brood } = await getBroodForRecords(db, actor, input.broodId, "farm_data.update");
  if (brood.status !== "brooding") throw new ValidationError("This brood has been split, so its delivery details are fixed.");

  const [updated] = await db
    .update(broods)
    .set({
      breed: input.breed,
      chicksDelivered: input.chicksDelivered,
      arrivalDate: input.arrivalDate,
      broodingDays: input.broodingDays,
      notes: input.notes?.trim() || null,
    })
    .where(and(eq(broods.id, brood.id), eq(broods.status, "brooding")))
    .returning();
  if (!updated) throw new ValidationError("This brood has just been split. Reload to see it.");
  return updated;
}

export type SplitBroodInput = {
  broodId: string;
  splitDate: string;
  /** One entry per batch: birds moved in, and slaughter age in weeks (9 to 12). */
  batches: { chicksPlaced: number; growOutWeeks: number }[];
};

/**
 * Move a brood's birds into batches. Batch sizes may not add up to more than the
 * birds still alive (delivered minus brooding deaths). Done once: the brood is then fixed.
 * Batches are numbered on through the season in slaughter order (0127, 0227 ...),
 * the youngest slaughter age first.
 */
export async function splitBrood(db: Db, actor: Actor, input: SplitBroodInput): Promise<Batch[]> {
  const { brood, season } = await getBroodForRecords(db, actor, input.broodId, "farm_data.create");
  if (brood.status !== "brooding") throw new ValidationError("This brood has already been split.");

  if (!isIsoDate(input.splitDate)) throw new ValidationError("Enter a valid split date.");
  if (input.splitDate < brood.arrivalDate) throw new ValidationError("The split date cannot be before the chicks arrived.");
  if (input.batches.length < 1 || input.batches.length > MAX_BATCHES_PER_BROOD) {
    throw new ValidationError(`Split into 1 to ${MAX_BATCHES_PER_BROOD} batches.`);
  }
  for (const b of input.batches) {
    if (!Number.isInteger(b.chicksPlaced) || b.chicksPlaced < 1) {
      throw new ValidationError("Each batch needs at least 1 bird.");
    }
    if (!isGrowOutWeeks(b.growOutWeeks)) {
      throw new ValidationError("Choose a slaughter age of 9, 10, 11 or 12 weeks.");
    }
  }

  const [{ deaths }] = await db
    .select({ deaths: sql<number>`coalesce(sum(${mortalityEntries.count}), 0)::int` })
    .from(mortalityEntries)
    .where(
      and(eq(mortalityEntries.broodId, brood.id), isNull(mortalityEntries.batchId), eq(mortalityEntries.isCurrent, true)),
    );
  const available = birdsAvailableToSplit(brood.chicksDelivered, Number(deaths));
  const total = input.batches.reduce((n, b) => n + b.chicksPlaced, 0);
  if (total > available) {
    throw new ValidationError(
      `The batches add up to ${total} birds, but only ${available} are alive (${brood.chicksDelivered} delivered, ${deaths} died while brooding).`,
    );
  }

  // Youngest slaughter age first, so batch numbers follow slaughter order.
  const ordered = [...input.batches].sort((a, b) => a.growOutWeeks - b.growOutWeeks);
  const existing = await db.select({ code: batches.code }).from(batches).where(eq(batches.farmId, brood.farmId));
  const codes = nextBatchNumbers(season.year, existing.map((r) => r.code), ordered.length);
  const rows = ordered.map(
    (b, i) =>
      sql`(${codes[i]}::text, ${b.chicksPlaced}::int, ${b.growOutWeeks}::int, ${targetSlaughterWeekFor(brood.arrivalDate, b.growOutWeeks)}::date, ${i}::int)`,
  );

  // One statement, so it is atomic on every driver (Neon's HTTP driver has no interactive
  // transactions): claim the brood only if it is still brooding, and create the batches only if
  // the claim succeeded. A second split, even at the same moment, claims nothing and creates nothing.
  let result: unknown;
  try {
    result = await db.execute(sql`
    with claimed as (
      update ${broods}
      set status = 'split', split_date = ${input.splitDate}::date
      where id = ${brood.id} and status = 'brooding'
      returning id, farm_id, season_id, breed, arrival_date
    ),
    new_batches (code, chicks_placed, grow_out_weeks, target_slaughter_week, position) as (
      values ${sql.join(rows, sql`, `)}
    )
    insert into ${batches}
      (farm_id, season_id, brood_id, code, breed, chicks_placed, arrival_date, grow_out_weeks, target_slaughter_week, stage, created_by)
    select c.farm_id, c.season_id, c.id, n.code, c.breed, n.chicks_placed, c.arrival_date, n.grow_out_weeks, n.target_slaughter_week,
      'pasture', ${actor.userId}
    from claimed c cross join new_batches n
    order by n.position
    returning id
  `);
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("Another batch was numbered at the same moment. Please try again.");
    throw error;
  }
  // node-postgres and PGlite return { rows }, neon-http returns the rows themselves.
  const returned = (
    result && typeof result === "object" && "rows" in result ? (result as { rows: unknown[] }).rows : result
  ) as { id: string }[];
  const ids = returned.map((r) => r.id);
  if (ids.length === 0) throw new ValidationError("This brood has already been split.");
  // A batch number taken at the same moment by another split fails the unique index above,
  // so the statement (and the split) is rolled back; the farmer can simply try again.

  return db.select().from(batches).where(inArray(batches.id, ids)).orderBy(asc(batches.code));
}
