import { and, asc, desc, eq, getTableColumns, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { batches, broods, mortalityEntries, networkSettings, seasons } from "@/db/schema";
import { isIsoDate, todayInLondon } from "@/lib/dates";
import { DEFAULT_MORTALITY_ALERT_BPS, MORTALITY_CAUSE_LABELS, type MortalityCause } from "@/lib/mortality";
import type { Actor } from "../permissions";
import { NotFoundError, ValidationError } from "./errors";
import { resolveFarmScope } from "./scope";
import { getSeasonForRecords } from "./seasons";

export type MortalityEntry = typeof mortalityEntries.$inferSelect;

export const MAX_DEATHS_PER_ENTRY = 20_000;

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
    .innerJoin(broods, eq(broods.id, mortalityEntries.broodId))
    .innerJoin(seasons, eq(seasons.id, broods.seasonId))
    .where(and(...conditions))
    .orderBy(asc(mortalityEntries.date));
}

/** The network-wide mortality alert threshold in basis points (700 = 7%). */
export async function getMortalityAlertBps(db: Db): Promise<number> {
  const [row] = await db.select({ bps: networkSettings.mortalityAlertBps }).from(networkSettings).limit(1);
  return row?.bps ?? DEFAULT_MORTALITY_ALERT_BPS;
}

export type MortalityRow = MortalityEntry & { batchCode: string | null };

/**
 * Current entries for a brood (the scope check is done by the caller, through getBrood or getBatch).
 * With `batchId`, only that batch's entries; with `batchId: null`, only the brooding entries.
 */
export async function listCurrentMortality(
  db: Db,
  where: { farmId: string; broodId: string; batchId?: string | null },
): Promise<MortalityRow[]> {
  const conditions = [
    eq(mortalityEntries.farmId, where.farmId),
    eq(mortalityEntries.broodId, where.broodId),
    eq(mortalityEntries.isCurrent, true),
  ];
  if (where.batchId === null) conditions.push(sql`${mortalityEntries.batchId} is null`);
  else if (where.batchId) conditions.push(eq(mortalityEntries.batchId, where.batchId));
  return db
    .select({ ...getTableColumns(mortalityEntries), batchCode: batches.code })
    .from(mortalityEntries)
    .leftJoin(batches, eq(batches.id, mortalityEntries.batchId))
    .where(and(...conditions))
    .orderBy(desc(mortalityEntries.date), desc(mortalityEntries.createdAt));
}

async function sumDeaths(db: Db, where: { broodId: string; batchId: string | null }): Promise<number> {
  const [{ deaths }] = await db
    .select({ deaths: sql<number>`coalesce(sum(${mortalityEntries.count}), 0)::int` })
    .from(mortalityEntries)
    .where(
      and(
        eq(mortalityEntries.broodId, where.broodId),
        eq(mortalityEntries.isCurrent, true),
        where.batchId === null ? sql`${mortalityEntries.batchId} is null` : eq(mortalityEntries.batchId, where.batchId),
      ),
    );
  return Number(deaths);
}

type Target = {
  farmId: string;
  broodId: string;
  batchId: string | null;
  /** Earliest and latest dates an entry may have. */
  from: string;
  to: string;
  /** Birds in the brood or batch before any deaths. */
  birds: number;
  label: string;
};

/** Where a new or corrected entry belongs, and the limits on it. */
async function resolveTarget(
  db: Db,
  actor: Actor,
  ref: { broodId: string; batchId: string | null },
  today: string,
  action: string,
  forCorrection: boolean,
): Promise<Target> {
  const [brood] = await db.select().from(broods).where(eq(broods.id, ref.broodId));
  if (!brood) throw new NotFoundError("Brood not found.");
  const season = await getSeasonForRecords(db, actor, brood.seasonId, {
    entity: "mortality_entry",
    entityId: ref.batchId ?? brood.id,
    action,
  });
  if (season.farmId !== brood.farmId) throw new NotFoundError("Brood not found.");

  if (ref.batchId === null) {
    // Brooding deaths: on the brood, from arrival until the split.
    if (brood.status !== "brooding" && !forCorrection) {
      throw new ValidationError("This brood has been split. Record deaths on its batches instead.");
    }
    return {
      farmId: brood.farmId,
      broodId: brood.id,
      batchId: null,
      from: brood.arrivalDate,
      to: brood.splitDate ?? today,
      birds: brood.chicksDelivered,
      label: `brood ${brood.code}`,
    };
  }

  const [batch] = await db
    .select()
    .from(batches)
    .where(and(eq(batches.id, ref.batchId), eq(batches.broodId, brood.id)));
  if (!batch) throw new NotFoundError("Batch not found.");
  if (batch.stage !== "pasture" && !forCorrection) {
    throw new ValidationError("This batch is no longer on pasture. Change its stage back to record deaths.");
  }
  return {
    farmId: brood.farmId,
    broodId: brood.id,
    batchId: batch.id,
    from: brood.splitDate ?? brood.arrivalDate,
    to: today,
    birds: batch.chicksPlaced,
    label: `batch ${batch.code}`,
  };
}

function checkEntry(input: { date: string; count: number; cause: string }, target: Target, today: string) {
  if (!isIsoDate(input.date)) throw new ValidationError("Enter a valid date.");
  if (input.date < target.from) {
    throw new ValidationError(
      target.batchId ? "That date is before the birds went out to pasture." : "That date is before the chicks arrived.",
    );
  }
  if (input.date > today) throw new ValidationError("That date is in the future.");
  if (input.date > target.to) throw new ValidationError("That date is after brooding ended. Record it on the batch instead.");
  if (!Number.isInteger(input.count) || input.count < 0 || input.count > MAX_DEATHS_PER_ENTRY) {
    throw new ValidationError("Enter the number of birds that died, as a whole number.");
  }
  if (!(input.cause in MORTALITY_CAUSE_LABELS)) throw new ValidationError("Choose a cause.");
}

export type RecordMortalityInput = {
  broodId: string;
  /** Null while brooding; the batch after the split. */
  batchId: string | null;
  date: string;
  count: number;
  cause: MortalityCause;
  notes?: string | null;
  /** For tests. Defaults to today in Europe/London. */
  today?: string;
};

/** Record deaths on a brood (while brooding) or a batch (after the split). */
export async function recordMortality(db: Db, actor: Actor, input: RecordMortalityInput): Promise<MortalityEntry> {
  const today = input.today ?? todayInLondon();
  const target = await resolveTarget(db, actor, input, today, "farm_data.create", false);
  checkEntry(input, target, today);

  const alive = target.birds - (await sumDeaths(db, target));
  if (input.count > alive) {
    throw new ValidationError(`That is more than the ${alive} birds alive in ${target.label}.`);
  }

  const [entry] = await db
    .insert(mortalityEntries)
    .values({
      farmId: target.farmId,
      broodId: target.broodId,
      batchId: target.batchId,
      date: input.date,
      count: input.count,
      cause: input.cause,
      notes: input.notes?.trim() || null,
      createdBy: actor.userId,
    })
    .returning();
  return entry;
}

export type CorrectMortalityInput = {
  entryId: string;
  date: string;
  count: number;
  cause: MortalityCause;
  notes?: string | null;
  reason: string;
  today?: string;
};

/**
 * Correct an entry. Food safety records are never edited or deleted: the old row is kept,
 * marked not current, and a new row records the corrected values, who corrected it, when and why.
 */
export async function correctMortality(db: Db, actor: Actor, input: CorrectMortalityInput): Promise<MortalityEntry> {
  const today = input.today ?? todayInLondon();
  const [old] = await db.select().from(mortalityEntries).where(eq(mortalityEntries.id, input.entryId));
  if (!old) throw new NotFoundError("Entry not found.");
  const target = await resolveTarget(db, actor, { broodId: old.broodId, batchId: old.batchId }, today, "farm_data.correct", true);
  if (target.farmId !== old.farmId) throw new NotFoundError("Entry not found.");
  if (!old.isCurrent) throw new ValidationError("This entry has already been corrected. Correct the latest version.");
  const reason = input.reason.trim();
  if (reason.length < 3) throw new ValidationError("Give a reason for the correction.");
  checkEntry(input, target, today);

  const alive = target.birds - (await sumDeaths(db, target)) + old.count;
  if (input.count > alive) {
    throw new ValidationError(`That is more than the ${alive} birds alive in ${target.label}.`);
  }

  // One statement, so it is atomic on every driver: retire the old row only if it is still
  // current, and insert the correction only if that worked.
  const result: unknown = await db.execute(sql`
    with old as (
      update ${mortalityEntries} set is_current = false
      where id = ${old.id} and is_current = true
      returning id, farm_id, brood_id, batch_id
    )
    insert into ${mortalityEntries}
      (farm_id, brood_id, batch_id, date, count, cause, notes, is_current, supersedes_id,
       corrected_by, corrected_at, correction_reason, created_by)
    select farm_id, brood_id, batch_id, ${input.date}::date, ${input.count}::int, ${input.cause}::mortality_cause,
      ${input.notes?.trim() || null}, true, id, ${actor.userId}, now(), ${reason}, ${actor.userId}
    from old
    returning id
  `);
  const rows = (
    result && typeof result === "object" && "rows" in result ? (result as { rows: unknown[] }).rows : result
  ) as { id: string }[];
  if (rows.length === 0) throw new ValidationError("This entry has just been corrected by someone else. Reload to see it.");
  const [entry] = await db.select().from(mortalityEntries).where(eq(mortalityEntries.id, rows[0].id));
  return entry;
}
