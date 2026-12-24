import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { batches, chillEntries, coneFills, evisceratedBirds, farms, fridgeReadings, seasons, slaughterBirds, slaughterDays, slaughterPeople, slaughterSources, users } from "@/db/schema";
import { isIsoDate } from "@/lib/dates";
import { REJECT_REASONS, type RejectReason, wasteClass } from "@/lib/assist";
import { UNFIT_REASONS, type UnfitReason, fridgeStatus, isAlertReading, slaughterSummary } from "@/lib/slaughter";
import { type Actor, canViewSeason, isZmmcRole } from "../permissions";
import { NotFoundError, ValidationError, isUniqueViolation } from "./errors";
import { resolveFarmScope } from "./scope";
import { getSeasonForRecords } from "./seasons";

export type SlaughterDay = typeof slaughterDays.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Slaughter days the actor can see (staff: current season only), newest first. */
export async function listSlaughterDays(db: Db, actor: Actor, farmId?: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "slaughter_day" });
  return db
    .select({
      day: slaughterDays,
      seasonName: seasons.name,
      seasonStatus: seasons.status,
      batchCode: sql<string | null>`coalesce(${batches.code}, ${slaughterSources.batchRef})`,
      otherFarm: sql<string | null>`case when not ${slaughterSources.ownBirds} then ${slaughterSources.farmName} end`,
      birds: sql<number>`(select count(*) from ${slaughterBirds} b where b.slaughter_day_id = ${slaughterDays.id} and b.is_current)::int`,
      unfit: sql<number>`(select count(*) from ${slaughterBirds} b where b.slaughter_day_id = ${slaughterDays.id} and b.is_current and not b.fit)::int + (select count(*) from ${evisceratedBirds} e where e.slaughter_day_id = ${slaughterDays.id} and e.is_current and e.outcome = 'rejected')::int`,
    })
    .from(slaughterDays)
    .innerJoin(seasons, eq(seasons.id, slaughterDays.seasonId))
    .leftJoin(batches, eq(batches.id, slaughterDays.batchId))
    .leftJoin(slaughterSources, and(eq(slaughterSources.slaughterDayId, slaughterDays.id), eq(slaughterSources.isCurrent, true)))
    .where(and(eq(slaughterDays.farmId, scoped), actor.role === "farm_staff" ? eq(seasons.status, "active") : undefined))
    .orderBy(desc(slaughterDays.date));
}

export async function createSlaughterDay(
  db: Db,
  actor: Actor,
  input: { seasonId: string; date: string; batchId?: string | null; notes?: string | null },
): Promise<SlaughterDay> {
  const season = await getSeasonForRecords(db, actor, input.seasonId, { entity: "slaughter_day", action: "farm_data.create" });
  if (!isIsoDate(input.date)) throw new ValidationError("Enter the slaughter date.");
  if (input.batchId) {
    const [batch] = await db.select({ seasonId: batches.seasonId }).from(batches).where(eq(batches.id, input.batchId));
    if (!batch || batch.seasonId !== season.id) throw new ValidationError("Choose a batch from this season.");
  }
  try {
    const [row] = await db
      .insert(slaughterDays)
      .values({ farmId: season.farmId, seasonId: season.id, date: input.date, batchId: input.batchId || null, notes: input.notes?.trim() || null, createdBy: actor.userId })
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("There is already a slaughter day on that date.");
    throw error;
  }
}

async function loadDay(db: Db, dayId: string) {
  const [row] = await db
    .select({ day: slaughterDays, season: seasons })
    .from(slaughterDays)
    .innerJoin(seasons, eq(seasons.id, slaughterDays.seasonId))
    .where(eq(slaughterDays.id, dayId));
  if (!row) throw new NotFoundError("Slaughter day not found.");
  return row;
}

async function viewDay(db: Db, actor: Actor, dayId: string, farmId?: string) {
  const row = await loadDay(db, dayId);
  // Farm users are scoped to their own farm, so another farm's day reads as not found.
  const requested = isZmmcRole(actor.role) ? (farmId ?? row.day.farmId) : farmId;
  const scoped = await resolveFarmScope(db, actor, requested, { entity: "slaughter_day", entityId: dayId });
  if (scoped !== row.day.farmId || !canViewSeason(actor, row.season)) throw new NotFoundError("Slaughter day not found.");
  return row;
}

async function editDay(db: Db, actor: Actor, dayId: string) {
  const row = await viewDay(db, actor, dayId);
  await getSeasonForRecords(db, actor, row.season.id, { entity: "slaughter_day", entityId: dayId, action: "farm_data.update" });
  return row;
}

/** Whole birds rejected at evisceration in Slaughter Assist, after they had passed the cones. */
export async function rejectedAtEvisceration(db: Db, dayId: string): Promise<number> {
  return db.$count(evisceratedBirds, and(eq(evisceratedBirds.slaughterDayId, dayId), eq(evisceratedBirds.isCurrent, true), eq(evisceratedBirds.outcome, "rejected")));
}

/** Bird counts for a slaughter day: used here and on the packaging day. */
export async function slaughterDayFigures(db: Db, dayId: string) {
  const birds = await db
    .select({ slaughteredAt: slaughterBirds.slaughteredAt, fit: slaughterBirds.fit, unfitReason: slaughterBirds.unfitReason })
    .from(slaughterBirds)
    .where(and(eq(slaughterBirds.slaughterDayId, dayId), eq(slaughterBirds.isCurrent, true)));
  const summary = slaughterSummary(birds);
  const later = await rejectedAtEvisceration(db, dayId);
  return { ...summary, fit: summary.fit - later, unfit: summary.unfit + later };
}

/** A slaughter day with every bird, fridge entry and reading (removed ones too, for the record). */
export async function getSlaughterDay(db: Db, actor: Actor, dayId: string, farmId?: string) {
  const { day, season } = await viewDay(db, actor, dayId, farmId);
  const [batch] = day.batchId ? await db.select().from(batches).where(eq(batches.id, day.batchId)) : [null];
  const by = sql<string>`coalesce(${slaughterPeople.name}, ${users.name}, ${users.email})`;
  const birds = await db
    .select({
      id: slaughterBirds.id,
      slaughteredAt: slaughterBirds.slaughteredAt,
      fit: slaughterBirds.fit,
      unfitReason: slaughterBirds.unfitReason,
      unfitNote: slaughterBirds.unfitNote,
      isCurrent: slaughterBirds.isCurrent,
      correctionReason: slaughterBirds.correctionReason,
      byName: by,
    })
    .from(slaughterBirds)
    .innerJoin(users, eq(users.id, slaughterBirds.createdBy))
    .leftJoin(slaughterPeople, eq(slaughterPeople.id, slaughterBirds.personId))
    .where(eq(slaughterBirds.slaughterDayId, day.id))
    .orderBy(asc(slaughterBirds.slaughteredAt));
  const chills = await db
    .select({ id: chillEntries.id, birds: chillEntries.birds, chilledAt: chillEntries.chilledAt, isCurrent: chillEntries.isCurrent, correctionReason: chillEntries.correctionReason, byName: by })
    .from(chillEntries)
    .innerJoin(users, eq(users.id, chillEntries.createdBy))
    .leftJoin(slaughterPeople, eq(slaughterPeople.id, chillEntries.personId))
    .where(eq(chillEntries.slaughterDayId, day.id))
    .orderBy(asc(chillEntries.chilledAt));
  const readings = await db
    .select({
      id: fridgeReadings.id,
      readAt: fridgeReadings.readAt,
      temperatureC: fridgeReadings.temperatureC,
      note: fridgeReadings.note,
      alertSentAt: fridgeReadings.alertSentAt,
      isCurrent: fridgeReadings.isCurrent,
      correctionReason: fridgeReadings.correctionReason,
      byName: by,
    })
    .from(fridgeReadings)
    .innerJoin(users, eq(users.id, fridgeReadings.createdBy))
    .leftJoin(slaughterPeople, eq(slaughterPeople.id, fridgeReadings.personId))
    .where(eq(fridgeReadings.slaughterDayId, day.id))
    .orderBy(asc(fridgeReadings.readAt));
  const currentBirds = birds.filter((b) => b.isCurrent);
  const currentChills = chills.filter((c) => c.isCurrent);
  const currentReadings = readings.filter((r) => r.isCurrent);
  return {
    day,
    season,
    batch,
    birds,
    chills,
    readings,
    summary: slaughterSummary(currentBirds),
    rejectedLater: await rejectedAtEvisceration(db, day.id),
    chilled: currentChills.reduce((sum, c) => sum + c.birds, 0),
    fridge: fridgeStatus(currentReadings),
  };
}

export type SlaughterRecords = {
  birds?: { id: string; slaughteredAt: string; fit: boolean; unfitReason?: UnfitReason | null; unfitNote?: string | null }[];
  chills?: { id: string; birds: number; chilledAt: string }[];
  readings?: { id: string; readAt: string; temperatureC: number; note?: string | null }[];
};

function when(value: string, label: string): Date {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new ValidationError(`The ${label} time could not be read.`);
  // Phones keep time well, but refuse anything more than a day off.
  if (Math.abs(d.getTime() - Date.now()) > 36 * 3600_000) throw new ValidationError(`The ${label} time is more than a day out. Check the phone's clock.`);
  return d;
}

export type FridgeAlertReading = { id: string; temperatureC: number; readAt: Date };

/** Saves new fridge readings, marking and returning those that are alerts. One already saved is left as it is. */
export async function saveFridgeReadings(db: Db, dayId: string, readings: (typeof fridgeReadings.$inferInsert)[]): Promise<FridgeAlertReading[]> {
  const existing = await db
    .select({ id: fridgeReadings.id, readAt: fridgeReadings.readAt, temperatureC: fridgeReadings.temperatureC, isCurrent: fridgeReadings.isCurrent })
    .from(fridgeReadings)
    .where(eq(fridgeReadings.slaughterDayId, dayId));
  // A resend (even of a reading since removed) is not a new reading.
  const known = new Set(existing.map((e) => e.id));
  const values = readings.filter((r) => !known.has(r.id));
  const alerts: FridgeAlertReading[] = [];
  let sofar = existing.filter((e) => e.isCurrent).map((e) => ({ id: e.id, readAt: e.readAt, temperatureC: Number(e.temperatureC) }));
  for (const v of [...values].sort((a, b) => a.readAt.getTime() - b.readAt.getTime())) {
    if (isAlertReading(sofar, v)) alerts.push({ id: v.id, temperatureC: v.temperatureC, readAt: v.readAt });
    sofar = [...sofar, v];
  }
  if (values.length) {
    const alertIds = new Set(alerts.map((a) => a.id));
    await db
      .insert(fridgeReadings)
      .values(values.map((v) => ({ ...v, alertSentAt: alertIds.has(v.id) ? new Date() : null })))
      .onConflictDoNothing({ target: fridgeReadings.id });
  }
  return alerts;
}

/**
 * Save what the phone sends: birds, fridge entries and readings. Ids are made on the phone, so a
 * resend is stored once. Returns the ids stored, and any new readings that are fridge alerts.
 */
export async function recordSlaughterRecords(db: Db, actor: Actor, input: { slaughterDayId: string } & SlaughterRecords) {
  const { day } = await editDay(db, actor, input.slaughterDayId);
  const birds = input.birds ?? [];
  const chills = input.chills ?? [];
  const readings = input.readings ?? [];
  if (birds.length + chills.length + readings.length > 1000) throw new ValidationError("Too many records at once.");
  for (const r of [...birds, ...chills, ...readings]) if (!UUID.test(r.id)) throw new ValidationError("Bad record id.");
  if (birds.length && day.finishedAt) throw new ValidationError("Slaughter has been finished for this day. Reopen it to add birds.");

  // Check everything before saving anything.
  const base = { farmId: day.farmId, slaughterDayId: day.id, createdBy: actor.userId };
  const birdValues = birds.map((b) => {
    const reason = b.fit ? null : (b.unfitReason ?? null);
    if (!b.fit && (!reason || !UNFIT_REASONS.includes(reason))) throw new ValidationError("Choose why the bird is unfit.");
    if (reason === "other" && !b.unfitNote?.trim()) throw new ValidationError("Add a note saying why the bird is unfit.");
    return { ...base, id: b.id, slaughteredAt: when(b.slaughteredAt, "bird"), fit: b.fit, unfitReason: reason, unfitNote: b.unfitNote?.trim().slice(0, 500) || null };
  });
  const chillValues = chills.map((c) => {
    if (!Number.isInteger(c.birds) || c.birds < 1 || c.birds > 5000) throw new ValidationError("Enter the number of birds put in the fridge.");
    return { ...base, id: c.id, birds: c.birds, chilledAt: when(c.chilledAt, "fridge") };
  });
  const readingValues = readings.map((r) => {
    if (!Number.isFinite(r.temperatureC) || r.temperatureC < -30 || r.temperatureC > 60) throw new ValidationError("A temperature is outside what a fridge can read.");
    return { ...base, id: r.id, readAt: when(r.readAt, "reading"), temperatureC: Math.round(r.temperatureC * 10) / 10, note: r.note?.trim().slice(0, 500) || null };
  });

  if (birdValues.length) await db.insert(slaughterBirds).values(birdValues).onConflictDoNothing({ target: slaughterBirds.id });
  if (chillValues.length) await db.insert(chillEntries).values(chillValues).onConflictDoNothing({ target: chillEntries.id });
  const alerts = readingValues.length ? await saveFridgeReadings(db, day.id, readingValues) : [];

  const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
  const stored = [
    ...(birds.length ? ids(await db.select({ id: slaughterBirds.id }).from(slaughterBirds).where(and(eq(slaughterBirds.slaughterDayId, day.id), inArray(slaughterBirds.id, birds.map((b) => b.id))))) : []),
    ...(chills.length ? ids(await db.select({ id: chillEntries.id }).from(chillEntries).where(and(eq(chillEntries.slaughterDayId, day.id), inArray(chillEntries.id, chills.map((c) => c.id))))) : []),
    ...(readings.length ? ids(await db.select({ id: fridgeReadings.id }).from(fridgeReadings).where(and(eq(fridgeReadings.slaughterDayId, day.id), inArray(fridgeReadings.id, readings.map((r) => r.id))))) : []),
  ];
  return { day, stored, alerts };
}

const TABLES = { bird: slaughterBirds, chill: chillEntries, reading: fridgeReadings } as const;
export type SlaughterRecordKind = keyof typeof TABLES;

/** A record made in error: kept, marked not current with who, when and why. */
export async function removeSlaughterRecord(db: Db, actor: Actor, input: { kind: SlaughterRecordKind; id: string; reason: string }) {
  const table = TABLES[input.kind];
  if (!table) throw new NotFoundError("Record not found.");
  const [row] = await db.select({ dayId: table.slaughterDayId, isCurrent: table.isCurrent }).from(table).where(eq(table.id, input.id));
  if (!row) throw new NotFoundError("Record not found.");
  await editDay(db, actor, row.dayId);
  const reason = input.reason.trim();
  if (!reason) throw new ValidationError("Say why it is being removed.");
  if (!row.isCurrent) return;
  await db
    .update(table)
    .set({ isCurrent: false, correctedBy: actor.userId, correctedAt: new Date(), correctionReason: reason.slice(0, 500) })
    .where(eq(table.id, input.id));
  // A bird from Slaughter Assist: its cone filling goes with it, or it would show as still in the cone.
  if (input.kind === "bird") {
    const [bird] = await db.select({ fillId: slaughterBirds.coneFillId }).from(slaughterBirds).where(eq(slaughterBirds.id, input.id));
    if (bird?.fillId) {
      await db
        .update(coneFills)
        .set({ isCurrent: false, correctedBy: actor.userId, correctedAt: new Date(), correctionReason: reason.slice(0, 500) })
        .where(and(eq(coneFills.id, bird.fillId), eq(coneFills.isCurrent, true)));
    }
  }
}

/**
 * Change a bird between fit and unfit after it was tapped: the old row stays (not current)
 * and a new row with the same time takes its place.
 */
export async function correctBird(
  db: Db,
  actor: Actor,
  input: { birdId: string; fit: boolean; unfitReason?: UnfitReason | null; unfitNote?: string | null },
) {
  const [bird] = await db.select().from(slaughterBirds).where(eq(slaughterBirds.id, input.birdId));
  if (!bird || !bird.isCurrent) throw new NotFoundError("Bird not found.");
  const { day } = await editDay(db, actor, bird.slaughterDayId);
  const reason = input.fit ? null : (input.unfitReason ?? null);
  if (!input.fit && (!reason || !UNFIT_REASONS.includes(reason))) throw new ValidationError("Choose why the bird is unfit.");
  if (reason === "other" && !input.unfitNote?.trim()) throw new ValidationError("Add a note saying why the bird is unfit.");
  // Birds from Slaughter Assist keep their cone, bleed time and who tapped; a reject has a waste class.
  const waste = bird.coneFillId && reason ? wasteClass(REJECT_REASONS.some((r) => r.value === reason) ? (reason as RejectReason) : "other", false) : null;
  const result = await db.execute(sql`
    with old as (
      update ${slaughterBirds} set is_current = false, corrected_by = ${actor.userId}, corrected_at = now(),
        correction_reason = ${input.fit ? "Changed to fit" : "Changed to unfit"}
      where id = ${bird.id} and is_current returning slaughtered_at, cone_fill_id, bled_out_at, person_id, device_id
    )
    insert into ${slaughterBirds} (id, farm_id, slaughter_day_id, slaughtered_at, fit, unfit_reason, unfit_note, cone_fill_id, bled_out_at, waste_class, person_id, device_id, created_by)
    select gen_random_uuid(), ${day.farmId}, ${day.id}, slaughtered_at, ${input.fit}, ${reason}::unfit_reason, ${input.unfitNote?.trim().slice(0, 500) || null}, cone_fill_id, bled_out_at, ${waste}::int, person_id, device_id, ${actor.userId} from old
    returning id
  `);
  const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { id: string }[];
  if (!rows[0]) throw new NotFoundError("Bird not found.");
  return { id: rows[0].id };
}

/** Finish (or reopen) slaughter. Optionally mark the batch processed. Fridge readings carry on either way. */
export async function setSlaughterFinished(db: Db, actor: Actor, input: { slaughterDayId: string; finished: boolean; markBatchProcessed?: boolean }) {
  const { day } = await editDay(db, actor, input.slaughterDayId);
  if (input.finished) {
    const figures = await slaughterDayFigures(db, day.id);
    if (figures.total === 0) throw new ValidationError("No birds have been recorded yet.");
  }
  await db
    .update(slaughterDays)
    .set({ finishedAt: input.finished ? new Date() : null, finishedBy: input.finished ? actor.userId : null })
    .where(eq(slaughterDays.id, day.id));
  if (input.finished && input.markBatchProcessed && day.batchId) {
    await db.update(batches).set({ stage: "processed" }).where(and(eq(batches.id, day.batchId), eq(batches.farmId, day.farmId)));
  }
}

/** Slaughter days a packaging day can draw from: this season's, newest first. */
export async function slaughterDaysForPackaging(db: Db, actor: Actor, seasonId: string, farmId?: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "slaughter_day" });
  return db
    .select({ id: slaughterDays.id, date: slaughterDays.date, batchId: slaughterDays.batchId })
    .from(slaughterDays)
    .where(and(eq(slaughterDays.farmId, scoped), eq(slaughterDays.seasonId, seasonId)))
    .orderBy(desc(slaughterDays.date));
}

/** Who to email about a fridge alert: the farm's owners and ZMMC ops (admins if there is no ops user). */
export async function fridgeAlertRecipients(db: Db, farmId: string): Promise<{ owners: string[]; zmmc: string[]; farmName: string }> {
  const [farm] = await db.select({ name: farms.name }).from(farms).where(eq(farms.id, farmId));
  const people = await db
    .select({ email: users.email, role: users.role, farmId: users.farmId })
    .from(users)
    .where(isNull(users.disabledAt));
  const owners = people.filter((p) => p.role === "farm_owner" && p.farmId === farmId).map((p) => p.email);
  const ops = people.filter((p) => p.role === "zmmc_ops").map((p) => p.email);
  const admins = people.filter((p) => p.role === "zmmc_admin").map((p) => p.email);
  return { owners, zmmc: ops.length ? ops : admins, farmName: farm?.name ?? "A farm" };
}

