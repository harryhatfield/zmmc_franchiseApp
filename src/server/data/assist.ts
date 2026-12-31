import { createHash, randomBytes, randomInt } from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, max, ne, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import {
  batches,
  birdProbes,
  chillEntries,
  coneFills,
  deviceCodes,
  evisceratedBirds,
  farmDevices,
  farms,
  fridgeReadings,
  knifeChanges,
  rackedBirds,
  roomReadings,
  scaldChecks,
  seasons,
  slaughterBirds,
  slaughterChecks,
  slaughterDays,
  slaughterPeople,
  slaughterSources,
} from "@/db/schema";
import {
  type AssistEvent,
  type AssistState,
  BLEED_SECONDS,
  type BirdSource,
  CONES,
  type DayState,
  type Gutter,
  NOT_APPROVED,
  PARTS,
  REJECT_REASONS,
  type Station,
  STATIONS,
  STUNNER_CHECKS,
  CUT_KNIFE_CAUSES,
  checkSource,
  currentRack,
  fciChecks,
  outcomeOf,
  processed,
  wasteClass,
} from "@/lib/assist";
import { addDays, todayInLondon } from "@/lib/dates";
import { type Actor, canManageFarmSettings } from "../permissions";
import { ForbiddenError, NotFoundError, ValidationError, isUniqueViolation } from "./errors";
import { resolveFarmScope } from "./scope";
import { type FridgeAlertReading, saveFridgeReadings } from "./slaughter";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const CODE_MINUTES = 10;
/** An iPad counts as being on its station while it has checked in this recently. */
const PRESENT_SECONDS = 60;
/** One left on a station that has gone quiet is mentioned for this long: it may hold taps not yet sent. */
const SILENT_HOURS = 14;

export type Device = typeof farmDevices.$inferSelect;

// ---------- the owner's side: names and iPads

async function manageFarm(db: Db, actor: Actor, farmId?: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "slaughter_assist", action: "farm_data.update" });
  if (!canManageFarmSettings(actor, scoped)) throw new ForbiddenError("Only the farm owner or ZMMC can set up Slaughter Assist.");
  return scoped;
}

/** Names and iPads for the set-up page: the farm owner, or ZMMC. */
export async function getAssistSetup(db: Db, actor: Actor, farmId?: string) {
  const scoped = await manageFarm(db, actor, farmId);
  const people = await db
    .select({ id: slaughterPeople.id, name: slaughterPeople.name })
    .from(slaughterPeople)
    .where(and(eq(slaughterPeople.farmId, scoped), isNull(slaughterPeople.archivedAt)))
    .orderBy(asc(slaughterPeople.name));
  const devices = await db
    .select({ id: farmDevices.id, name: farmDevices.name, lastSeenAt: farmDevices.lastSeenAt, createdAt: farmDevices.createdAt })
    .from(farmDevices)
    .where(and(eq(farmDevices.farmId, scoped), isNull(farmDevices.revokedAt)))
    .orderBy(asc(farmDevices.createdAt));
  return { people, devices };
}

export async function addSlaughterPerson(db: Db, actor: Actor, input: { farmId?: string; name: string }) {
  const farmId = await manageFarm(db, actor, input.farmId);
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name || name.length > 40) throw new ValidationError("Enter a name of up to 40 letters.");
  const { people } = await getAssistSetup(db, actor, farmId);
  if (people.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new ValidationError(`${name} is already on the list. Add a surname or initial to tell them apart.`);
  const [row] = await db.insert(slaughterPeople).values({ farmId, name, createdBy: actor.userId }).returning();
  return row;
}

/** Takes a name off the iPads. Their past records keep it. */
export async function removeSlaughterPerson(db: Db, actor: Actor, input: { farmId?: string; personId: string }) {
  const farmId = await manageFarm(db, actor, input.farmId);
  const [row] = await db
    .update(slaughterPeople)
    .set({ archivedAt: new Date() })
    .where(and(eq(slaughterPeople.id, input.personId), eq(slaughterPeople.farmId, farmId)))
    .returning();
  if (!row) throw new NotFoundError("That name could not be found.");
}

/** A one-time code to type into a new iPad. Shown once: only its hash is stored. */
export async function createDeviceCode(db: Db, actor: Actor, input: { farmId?: string; deviceName: string }) {
  const farmId = await manageFarm(db, actor, input.farmId);
  const deviceName = input.deviceName.trim();
  if (!deviceName || deviceName.length > 40) throw new ValidationError("Give the iPad a name of up to 40 letters, for example iPad 1.");
  const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
  const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000);
  await db.insert(deviceCodes).values({ farmId, codeHash: hash(code), deviceName, expiresAt, createdBy: actor.userId });
  return { code, expiresAt };
}

/** Switches an iPad off: its next check in is refused. */
export async function revokeDevice(db: Db, actor: Actor, input: { farmId?: string; deviceId: string }) {
  const farmId = await manageFarm(db, actor, input.farmId);
  const [row] = await db
    .update(farmDevices)
    .set({ revokedAt: new Date(), revokedBy: actor.userId })
    .where(and(eq(farmDevices.id, input.deviceId), eq(farmDevices.farmId, farmId), isNull(farmDevices.revokedAt)))
    .returning({ id: farmDevices.id });
  if (!row) throw new NotFoundError("That iPad could not be found.");
}

// ---------- the iPad's side

/** Swaps a one-time code for the iPad's own token. The code works once. */
export async function pairDevice(db: Db, code: string): Promise<{ token: string; device: Device }> {
  const digits = code.replace(/\D/g, "");
  const now = new Date();
  const [row] =
    digits.length === 8
      ? await db
          .update(deviceCodes)
          .set({ usedAt: now })
          .where(and(eq(deviceCodes.codeHash, hash(digits)), isNull(deviceCodes.usedAt), gt(deviceCodes.expiresAt, now)))
          .returning()
      : [];
  if (!row) throw new ValidationError("That code is wrong or has run out. Ask for a new one.");
  const token = randomBytes(32).toString("base64url");
  const [device] = await db.insert(farmDevices).values({ farmId: row.farmId, name: row.deviceName, tokenHash: hash(token), createdBy: row.createdBy }).returning();
  return { token, device };
}

export async function findDevice(db: Db, token: string | undefined): Promise<Device | null> {
  if (!token) return null;
  const [device] = await db
    .select()
    .from(farmDevices)
    .where(and(eq(farmDevices.tokenHash, hash(token)), isNull(farmDevices.revokedAt)));
  return device ?? null;
}

/** Today's slaughter day, or yesterday's if it was left unfinished and today has none. */
async function currentDay(db: Db, farmId: string, today = todayInLondon()) {
  const rows = await db
    .select({ day: slaughterDays, seasonStatus: seasons.status })
    .from(slaughterDays)
    .innerJoin(seasons, eq(seasons.id, slaughterDays.seasonId))
    .where(and(eq(slaughterDays.farmId, farmId), gte(slaughterDays.date, addDays(today, -1)), lte(slaughterDays.date, today)))
    .orderBy(desc(slaughterDays.date));
  return rows.find((r) => r.seasonStatus === "active" && (r.day.date === today || !r.day.finishedAt))?.day ?? null;
}

type DayRow = typeof slaughterDays.$inferSelect;
const iso = (d: Date) => d.toISOString();

/** The typed-in details of birds that are not one of the farm's batches, if the day has them. */
export async function currentSource(db: Db, dayId: string) {
  const [row] = await db.select().from(slaughterSources).where(and(eq(slaughterSources.slaughterDayId, dayId), eq(slaughterSources.isCurrent, true)));
  return row ?? null;
}

async function dayBirds(db: Db, day: DayRow): Promise<DayState["batch"]> {
  if (day.batchId) {
    const [b] = await db.select().from(batches).where(eq(batches.id, day.batchId));
    return b ? { id: b.id, code: b.code, breed: b.breed, arrivalDate: b.arrivalDate, birdsSet: b.chicksPlaced, source: null } : null;
  }
  const s = await currentSource(db, day.id);
  if (!s) return null;
  const { ownBirds, farmName, cph, address, producerName, producerPhone, vetPractice, batchRef, breed, ageWeeks, birdsSet, medicines, withdrawalEnded, salmonella, salmonellaTestedOn, healthNotes } = s;
  const source: BirdSource = { ownBirds, farmName, cph, address, producerName, producerPhone, vetPractice, batchRef, breed, ageWeeks, birdsSet, medicines, withdrawalEnded, salmonella, salmonellaTestedOn, healthNotes };
  return { id: s.id, code: batchRef, breed, arrivalDate: null, birdsSet, source };
}

/** Racks with birds on, and those already in the chiller. */
async function dayRacks(db: Db, dayId: string): Promise<DayState["racks"]> {
  const [filled, chilled] = await Promise.all([
    db
      .select({ rack: rackedBirds.rack, birds: sql<number>`count(*)::int`, firstAt: sql<string>`min(${rackedBirds.rackedAt})` })
      .from(rackedBirds)
      .where(and(eq(rackedBirds.slaughterDayId, dayId), eq(rackedBirds.isCurrent, true)))
      .groupBy(rackedBirds.rack),
    db
      .select({ rack: chillEntries.rack, id: chillEntries.id, at: chillEntries.chilledAt, birds: chillEntries.birds })
      .from(chillEntries)
      .where(and(eq(chillEntries.slaughterDayId, dayId), eq(chillEntries.isCurrent, true), isNotNull(chillEntries.rack))),
  ]);
  return [...new Set([...filled, ...chilled].map((r) => r.rack!))]
    .sort((a, b) => a - b)
    .map((rack) => {
      const on = filled.find((r) => r.rack === rack);
      const inside = chilled.find((r) => r.rack === rack);
      return { rack, birds: on?.birds ?? 0, firstAt: on ? iso(new Date(on.firstAt)) : null, chilled: inside ? { id: inside.id, at: iso(inside.at), birds: inside.birds } : null };
    });
}

/** What evisceration and the clean room have done. */
async function afterTheCones(db: Db, dayId: string): Promise<Pick<DayState, "evisceration" | "recentDone" | "racks" | "recentRacked" | "room" | "chiller" | "probe">> {
  const [done, knives, racks, recentRacked, [room], chiller, [probe]] = await Promise.all([
    db
      .select({ id: evisceratedBirds.id, personId: evisceratedBirds.personId, at: evisceratedBirds.doneAt, outcome: evisceratedBirds.outcome })
      .from(evisceratedBirds)
      .where(and(eq(evisceratedBirds.slaughterDayId, dayId), eq(evisceratedBirds.isCurrent, true)))
      .orderBy(desc(evisceratedBirds.doneAt)),
    db
      .select({ personId: knifeChanges.personId, at: max(knifeChanges.changedAt) })
      .from(knifeChanges)
      .where(and(eq(knifeChanges.slaughterDayId, dayId), eq(knifeChanges.isCurrent, true), notInArray(knifeChanges.cause, [...CUT_KNIFE_CAUSES])))
      .groupBy(knifeChanges.personId),
    dayRacks(db, dayId),
    db
      .select({ id: rackedBirds.id, rack: rackedBirds.rack })
      .from(rackedBirds)
      .where(and(eq(rackedBirds.slaughterDayId, dayId), eq(rackedBirds.isCurrent, true)))
      .orderBy(desc(rackedBirds.rackedAt))
      .limit(20),
    db
      .select({ temperatureC: roomReadings.temperatureC, at: roomReadings.readAt })
      .from(roomReadings)
      .where(and(eq(roomReadings.slaughterDayId, dayId), eq(roomReadings.isCurrent, true)))
      .orderBy(desc(roomReadings.readAt))
      .limit(1),
    db
      .select({ id: fridgeReadings.id, readAt: fridgeReadings.readAt, temperatureC: fridgeReadings.temperatureC })
      .from(fridgeReadings)
      .where(and(eq(fridgeReadings.slaughterDayId, dayId), eq(fridgeReadings.isCurrent, true)))
      .orderBy(asc(fridgeReadings.readAt)),
    db
      .select({ temperatureC: birdProbes.temperatureC, at: birdProbes.probedAt })
      .from(birdProbes)
      .where(and(eq(birdProbes.slaughterDayId, dayId), eq(birdProbes.isCurrent, true), eq(birdProbes.stage, "chiller")))
      .orderBy(desc(birdProbes.probedAt))
      .limit(1),
  ]);
  const changed = new Map(knives.map((k) => [k.personId, k.at!]));
  const people = [...new Set([...done.map((b) => b.personId), ...changed.keys()])];
  const evisceration = people.map((personId): Gutter => {
    const mine = done.filter((b) => b.personId === personId);
    const at = changed.get(personId);
    const since = at ? mine.filter((b) => b.at > at) : mine;
    return {
      personId,
      done: mine.filter((b) => b.outcome !== "rejected").length,
      partials: mine.filter((b) => b.outcome === "partial").length,
      rejected: mine.filter((b) => b.outcome === "rejected").length,
      since: since.length,
      rejectsSince: since.filter((b) => b.outcome !== "complete").length,
      changedAt: at ? iso(at) : null,
    };
  });
  return {
    evisceration,
    recentDone: done.slice(0, 40).map((b) => ({ ...b, at: iso(b.at) })),
    racks,
    recentRacked,
    room: room ? { ...room, at: iso(room.at) } : null,
    chiller: chiller.map((c) => ({ ...c, readAt: iso(c.readAt) })),
    probe: probe ? { ...probe, at: iso(probe.at) } : null,
  };
}

async function dayState(db: Db, day: DayRow): Promise<DayState> {
  const after = await afterTheCones(db, day.id);
  const batch = await dayBirds(db, day);
  const checks = await db
    .select()
    .from(slaughterChecks)
    .where(and(eq(slaughterChecks.slaughterDayId, day.id), eq(slaughterChecks.isCurrent, true)))
    .orderBy(desc(slaughterChecks.checkedAt), desc(slaughterChecks.createdAt));
  const birds = await db
    .select({ id: slaughterBirds.id, fit: slaughterBirds.fit, coneFillId: slaughterBirds.coneFillId, bledOutAt: slaughterBirds.bledOutAt })
    .from(slaughterBirds)
    .where(and(eq(slaughterBirds.slaughterDayId, day.id), eq(slaughterBirds.isCurrent, true)));
  const fills = await db
    .select({ id: coneFills.id, cone: coneFills.cone, startedAt: coneFills.startedAt })
    .from(coneFills)
    .where(and(eq(coneFills.slaughterDayId, day.id), eq(coneFills.isCurrent, true)))
    .orderBy(asc(coneFills.startedAt));
  const fillById = new Map(fills.map((f) => [f.id, f]));
  const taken = new Set(birds.map((b) => b.coneFillId));
  const stunner = checks.find((c) => c.kind !== "fci");
  const fci = checks.find((c) => c.kind === "fci");
  const [[cut], [scald]] = await Promise.all([
    db
      .select({ at: max(knifeChanges.changedAt) })
      .from(knifeChanges)
      .where(and(eq(knifeChanges.slaughterDayId, day.id), eq(knifeChanges.isCurrent, true), inArray(knifeChanges.cause, [...CUT_KNIFE_CAUSES]))),
    db
      .select({ temperatureC: scaldChecks.temperatureC, at: scaldChecks.checkedAt })
      .from(scaldChecks)
      .where(and(eq(scaldChecks.slaughterDayId, day.id), eq(scaldChecks.isCurrent, true)))
      .orderBy(desc(scaldChecks.checkedAt))
      .limit(1),
  ]);
  return {
    id: day.id,
    date: day.date,
    finishedAt: day.finishedAt ? iso(day.finishedAt) : null,
    batch,
    stunner: stunner ? { ok: stunner.kind === "stunner_ok", unit: stunner.unit!, at: iso(stunner.checkedAt) } : null,
    fci: fci ? { birdsReceived: fci.birdsReceived!, deadOnArrival: fci.deadOnArrival!, at: iso(fci.checkedAt) } : null,
    startedAt: fills[0] ? iso(fills[0].startedAt) : null,
    cones: fills.filter((f) => !taken.has(f.id)).map((f) => ({ fillId: f.id, cone: f.cone, startedAt: iso(f.startedAt) })),
    passed: birds.filter((b) => b.fit).length,
    rejected: birds.filter((b) => !b.fit).length,
    recentOut: birds
      .filter((b) => b.bledOutAt && b.coneFillId && fillById.has(b.coneFillId))
      .sort((a, b) => b.bledOutAt!.getTime() - a.bledOutAt!.getTime())
      .slice(0, 20)
      .map((b) => {
        const fill = fillById.get(b.coneFillId!)!;
        return { id: b.id, fillId: fill.id, cone: fill.cone, startedAt: iso(fill.startedAt), fit: b.fit };
      }),
    cutKnife: { since: fills.filter((f) => !cut.at || f.startedAt > cut.at).length, changedAt: cut.at ? iso(cut.at) : null },
    scald: scald ? { ...scald, at: iso(scald.at) } : null,
    ...after,
    closedAt: day.closedAt ? iso(day.closedAt) : null,
  };
}

/** Everything an iPad shows. */
export async function getAssistState(db: Db, device: Device, opts: { practice?: boolean } = {}): Promise<AssistState> {
  const { farmId } = device;
  const today = todayInLondon();
  const [farm] = await db.select({ name: farms.name, cph: farms.cph, fsaApprovalNumber: farms.fsaApprovalNumber }).from(farms).where(eq(farms.id, farmId));
  const people = await db
    .select({ id: slaughterPeople.id, name: slaughterPeople.name })
    .from(slaughterPeople)
    .where(and(eq(slaughterPeople.farmId, farmId), isNull(slaughterPeople.archivedAt)))
    .orderBy(asc(slaughterPeople.name));
  const placed = await db
    .select({ id: farmDevices.id, name: farmDevices.name, station: farmDevices.station, personId: farmDevices.personId, lastSeenAt: farmDevices.lastSeenAt })
    .from(farmDevices)
    .where(and(eq(farmDevices.farmId, farmId), isNull(farmDevices.revokedAt), isNotNull(farmDevices.station), gt(farmDevices.lastSeenAt, new Date(Date.now() - SILENT_HOURS * 3600_000))));
  const recent = Date.now() - PRESENT_SECONDS * 1000;
  const present = placed.filter((p) => p.lastSeenAt!.getTime() > recent);
  const row = await currentDay(db, farmId, today);
  const day = row ? await dayState(db, row) : null;
  const choosing = !day || (!day.startedAt && !day.finishedAt);
  const choices = choosing
    ? await db
        .select({ batch: batches })
        .from(batches)
        .innerJoin(seasons, eq(seasons.id, batches.seasonId))
        .where(and(eq(batches.farmId, farmId), eq(seasons.status, "active"), eq(batches.stage, "pasture")))
        .orderBy(asc(batches.targetSlaughterWeek), asc(batches.code))
    : [];
  return {
    serverTime: new Date().toISOString(),
    practice: Boolean(opts.practice),
    device: { id: device.id, name: device.name },
    farm,
    people,
    presence: present.filter((p) => p.personId).map((p) => ({ station: p.station as Station, personId: p.personId!, thisDevice: p.id === device.id })),
    batches: choices.map(({ batch: b }) => ({
      id: b.id,
      code: b.code,
      breed: b.breed,
      arrivalDate: b.arrivalDate,
      birdsSet: b.chicksPlaced,
      dueThisWeek: Boolean(b.targetSlaughterWeek && b.targetSlaughterWeek <= today && addDays(b.targetSlaughterWeek, 6) >= today),
    })),
    day,
    silent: placed.filter((p) => p.lastSeenAt!.getTime() <= recent && p.id !== device.id).map((p) => ({ name: p.name, lastSeenAt: iso(p.lastSeenAt!) })),
  };
}

/** Marks the iPad as in use, and where. */
export async function checkIn(db: Db, device: Device, at: { station?: string | null; personId?: string | null }) {
  const station = STATIONS.find((s) => s === at.station) ?? null;
  const personId = station && at.personId && (await isOnFarm(db, device.farmId, at.personId)) ? at.personId : null;
  await db.update(farmDevices).set({ lastSeenAt: new Date(), station, personId }).where(eq(farmDevices.id, device.id));
}

async function isOnFarm(db: Db, farmId: string, personId: string) {
  // A name taken off the list part way through a day still owns the taps it made.
  const [person] = await db.select({ id: slaughterPeople.id }).from(slaughterPeople).where(and(eq(slaughterPeople.id, personId), eq(slaughterPeople.farmId, farmId)));
  return Boolean(person);
}

/** Starts today's slaughter with a batch, or changes the batch before the first bird. */
export async function chooseBatch(db: Db, device: Device, batchId: string): Promise<void> {
  const [row] = await db
    .select({ batch: batches, seasonStatus: seasons.status })
    .from(batches)
    .innerJoin(seasons, eq(seasons.id, batches.seasonId))
    .where(and(eq(batches.id, batchId), eq(batches.farmId, device.farmId)));
  if (!row || row.seasonStatus !== "active" || row.batch.stage !== "pasture") throw new ValidationError("Choose a batch that is ready for slaughter.");
  const day = await currentDay(db, device.farmId);
  if (!day) {
    try {
      await db.insert(slaughterDays).values({ farmId: device.farmId, seasonId: row.batch.seasonId, date: todayInLondon(), batchId, createdBy: device.createdBy });
    } catch (error) {
      // Another iPad started the day a moment ago: carry on with that one.
      if (!isUniqueViolation(error)) throw error;
    }
    return;
  }
  if (day.batchId === batchId) return;
  await clearBirds(db, device, day);
  await db.update(slaughterDays).set({ batchId, seasonId: row.batch.seasonId }).where(eq(slaughterDays.id, day.id));
}

/** Before the first bird only: the day's birds are changing, so their details and the FCI no longer stand. */
async function clearBirds(db: Db, device: Device, day: DayRow) {
  if (day.finishedAt) throw new ValidationError("Slaughter has finished for today.");
  const state = await dayState(db, day);
  if (state.startedAt || state.passed + state.rejected > 0) throw new ValidationError("Slaughter has started, so the birds cannot be changed.");
  const changed = { isCurrent: false, correctedBy: device.createdBy, correctedAt: new Date(), correctionReason: "Birds changed before slaughter" };
  await db.update(slaughterSources).set(changed).where(and(eq(slaughterSources.slaughterDayId, day.id), eq(slaughterSources.isCurrent, true)));
  await db
    .update(slaughterChecks)
    .set(changed)
    .where(and(eq(slaughterChecks.slaughterDayId, day.id), eq(slaughterChecks.kind, "fci"), eq(slaughterChecks.isCurrent, true)));
}

/**
 * Starts today's slaughter with birds that are not one of the farm's batches, their food chain
 * information typed in; or changes those details before the first bird. Another farm's birds need
 * an FSA approved site: the small-scale exemption covers only birds slaughtered where they were reared.
 */
export async function startOtherSlaughter(db: Db, device: Device, input: { personId: string; source: BirdSource }): Promise<void> {
  const { farmId } = device;
  const today = todayInLondon();
  if (!(await isOnFarm(db, farmId, input.personId))) throw new ValidationError("That name is not on this farm's list.");
  const checked = checkSource(input.source, today);
  if ("error" in checked) throw new ValidationError(`${checked.error}.`);
  const [farm] = await db.select().from(farms).where(eq(farms.id, farmId));
  const { source } = checked;
  if (!source.ownBirds && !farm.fsaApprovalNumber) throw new ValidationError(NOT_APPROVED);
  const details = source.ownBirds
    ? {
        ...source,
        farmName: farm.name,
        cph: farm.cph,
        address: [farm.addressLine1, farm.addressLine2, farm.town, farm.postcode].filter(Boolean).join(", ") || null,
        producerName: null,
        producerPhone: null,
        vetPractice: null,
      }
    : source;

  let day = await currentDay(db, farmId, today);
  if (day) {
    await clearBirds(db, device, day);
    await db.update(slaughterDays).set({ batchId: null }).where(eq(slaughterDays.id, day.id));
  } else {
    const [season] = await db.select({ id: seasons.id }).from(seasons).where(and(eq(seasons.farmId, farmId), eq(seasons.status, "active"))).orderBy(desc(seasons.year));
    if (!season) throw new ValidationError("The farm has no current season. The owner sets one in the farm app under Seasons.");
    try {
      [day] = await db.insert(slaughterDays).values({ farmId, seasonId: season.id, date: today, createdBy: device.createdBy }).returning();
    } catch (error) {
      if (isUniqueViolation(error)) throw new ValidationError("Another iPad has just started today's slaughter. Go back and look at the batch.");
      throw error;
    }
  }
  try {
    await db.insert(slaughterSources).values({ ...details, farmId, slaughterDayId: day.id, siteApprovalNumber: farm.fsaApprovalNumber, personId: input.personId, deviceId: device.id, createdBy: device.createdBy });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("Another iPad has just entered today's birds. Go back and check them.");
    throw error;
  }
}

async function deviceDay(db: Db, device: Device, dayId: string) {
  const [row] = await db
    .select({ day: slaughterDays, seasonStatus: seasons.status })
    .from(slaughterDays)
    .innerJoin(seasons, eq(seasons.id, slaughterDays.seasonId))
    .where(and(eq(slaughterDays.id, dayId), eq(slaughterDays.farmId, device.farmId)));
  if (!row) throw new NotFoundError("Slaughter day not found.");
  if (row.seasonStatus !== "active") throw new ValidationError("This season is closed and can no longer be changed.");
  return row.day;
}

export type EventProblem = { id: string; error: string };

/**
 * Saves an iPad's taps, in order. An event already saved counts as saved, so a resend is safe.
 * One that breaks a rule is reported and the rest carry on, so it cannot block the iPad.
 */
export async function recordAssistEvents(db: Db, device: Device, input: { slaughterDayId: string; events: AssistEvent[] }): Promise<{ stored: string[]; problems: EventProblem[]; day: DayRow; alerts: FridgeAlertReading[] }> {
  const day = await deviceDay(db, device, input.slaughterDayId);
  const stored: string[] = [];
  const problems: EventProblem[] = [];
  const alerts: FridgeAlertReading[] = [];
  const people = new Set(
    input.events.length
      ? (await db.select({ id: slaughterPeople.id }).from(slaughterPeople).where(and(eq(slaughterPeople.farmId, device.farmId), inArray(slaughterPeople.id, input.events.map((e) => e.personId))))).map((p) => p.id)
      : [],
  );
  for (const event of input.events) {
    try {
      if (!people.has(event.personId)) throw new ValidationError("That name is not on this farm's list.");
      alerts.push(...(await saveEvent(db, device, day, event)));
      stored.push(event.id);
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      problems.push({ id: event.id, error: error.message });
    }
  }
  return { stored, problems, day, alerts };
}

function eventTime(at: string): Date {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) throw new ValidationError("The time could not be read.");
  if (d.getTime() - Date.now() > 5 * 60_000 || Date.now() - d.getTime() > 36 * 3600_000) throw new ValidationError("The time is out. Check this iPad's clock.");
  return d;
}

function temperature(value: number, low = -30, high = 60): number {
  if (!Number.isFinite(value) || value < low || value > high) throw new ValidationError("Check the temperature.");
  return Math.round(value * 10) / 10;
}

/** Saves one tap. Returns any chiller alert it raised. */
async function saveEvent(db: Db, device: Device, day: DayRow, e: AssistEvent): Promise<FridgeAlertReading[]> {
  if (e.type === "chiller_temp") {
    return saveFridgeReadings(db, day.id, [
      { id: e.id, farmId: device.farmId, slaughterDayId: day.id, personId: e.personId, deviceId: device.id, createdBy: device.createdBy, readAt: eventTime(e.at), temperatureC: temperature(e.temperatureC) },
    ]);
  }
  await saveTap(db, device, day, e);
  return [];
}

async function saveTap(db: Db, device: Device, day: DayRow, e: Exclude<AssistEvent, { type: "chiller_temp" }>): Promise<void> {
  const base = { id: e.id, farmId: device.farmId, slaughterDayId: day.id, personId: e.personId, deviceId: device.id, createdBy: device.createdBy };
  const at = eventTime(e.at);
  const mayAddBirds = () => {
    // Taps made before the finish, on an iPad that had no signal, still count.
    if (day.finishedAt && at > day.finishedAt) throw new ValidationError("Slaughter has finished for this day.");
  };

  // The other stations join once the slaughter-man has started the day.
  const started = async () => {
    const [fci] = await db.select({ id: slaughterChecks.id }).from(slaughterChecks).where(and(eq(slaughterChecks.slaughterDayId, day.id), eq(slaughterChecks.kind, "fci"), eq(slaughterChecks.isCurrent, true)));
    if (!fci) throw new ValidationError("The FCI has not been confirmed.");
  };

  switch (e.type) {
    case "stunner":
      await db
        .insert(slaughterChecks)
        .values({ ...base, kind: e.ok ? "stunner_ok" : "stunner_fault", unit: e.unit, checkedAt: at, confirmed: e.ok ? STUNNER_CHECKS : null })
        .onConflictDoNothing({ target: slaughterChecks.id });
      return;

    case "fci": {
      if (e.birdsReceived < 1 || e.birdsReceived > 20_000 || e.deadOnArrival < 0 || e.deadOnArrival > e.birdsReceived) throw new ValidationError("Check the bird numbers.");
      const batch = await dayBirds(db, day);
      if (!batch) throw new ValidationError("Choose the batch first.");
      await db
        .insert(slaughterChecks)
        .values({ ...base, kind: "fci", checkedAt: at, birdsSet: batch.birdsSet, birdsReceived: e.birdsReceived, deadOnArrival: e.deadOnArrival, confirmed: fciChecks(batch.source) })
        .onConflictDoNothing({ target: slaughterChecks.id });
      return;
    }

    case "fill": {
      const [saved] = await db.select({ id: coneFills.id }).from(coneFills).where(eq(coneFills.id, e.id));
      if (saved) return;
      mayAddBirds();
      if (!Number.isInteger(e.cone) || e.cone < 1 || e.cone > CONES) throw new ValidationError("That cone does not exist.");
      const checks = await db
        .select({ kind: slaughterChecks.kind })
        .from(slaughterChecks)
        .where(and(eq(slaughterChecks.slaughterDayId, day.id), eq(slaughterChecks.isCurrent, true), lte(slaughterChecks.checkedAt, at)))
        .orderBy(desc(slaughterChecks.checkedAt), desc(slaughterChecks.createdAt));
      if (checks.find((c) => c.kind !== "fci")?.kind !== "stunner_ok") throw new ValidationError("The stunner has not been checked and working.");
      if (!checks.some((c) => c.kind === "fci")) throw new ValidationError("The FCI has not been confirmed.");
      if (await openFill(db, day.id, e.cone)) throw new ValidationError(`Cone ${e.cone} already has a bird in it.`);
      await db.insert(coneFills).values({ ...base, cone: e.cone, startedAt: at }).onConflictDoNothing({ target: coneFills.id });
      return;
    }

    case "out": {
      const [saved] = await db.select({ id: slaughterBirds.id }).from(slaughterBirds).where(eq(slaughterBirds.id, e.id));
      if (saved) return;
      mayAddBirds();
      const [fill] = await db.select().from(coneFills).where(and(eq(coneFills.id, e.fillId), eq(coneFills.slaughterDayId, day.id), eq(coneFills.isCurrent, true)));
      if (!fill) throw new ValidationError("That bird is no longer in a cone.");
      if (at.getTime() - fill.startedAt.getTime() < BLEED_SECONDS * 1000) throw new ValidationError(`The bird in cone ${fill.cone} had not bled for ${BLEED_SECONDS} seconds.`);
      if (e.reject && !REJECT_REASONS.some((r) => r.value === e.reject!.reason)) throw new ValidationError("Choose why the bird is rejected.");
      try {
        await db.insert(slaughterBirds).values({
          ...base,
          slaughteredAt: fill.startedAt,
          bledOutAt: at,
          coneFillId: fill.id,
          fit: !e.reject,
          unfitReason: e.reject?.reason ?? null,
          wasteClass: e.reject ? wasteClass(e.reject.reason, e.reject.vet) : null,
          vetInstructed: e.reject ? e.reject.vet : null,
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new ValidationError(`The bird in cone ${fill.cone} was already taken out on another iPad.`);
        throw error;
      }
      return;
    }

    case "done": {
      await started();
      const { reject } = e;
      if (reject && !REJECT_REASONS.some((x) => x.value === reject.reason)) throw new ValidationError("Choose why the bird is rejected.");
      if (reject?.parts && (!reject.parts.length || reject.parts.some((p) => !PARTS.includes(p)))) throw new ValidationError("Choose which part is rejected.");
      await db
        .insert(evisceratedBirds)
        .values({
          ...base,
          doneAt: at,
          outcome: outcomeOf(reject),
          parts: reject?.parts ?? null,
          unfitReason: reject?.reason ?? null,
          wasteClass: reject ? wasteClass(reject.reason, reject.vet) : null,
          vetInstructed: reject ? reject.vet : null,
        })
        .onConflictDoNothing({ target: evisceratedBirds.id });
      return;
    }

    case "knife":
      await db.insert(knifeChanges).values({ ...base, changedAt: at, cause: e.cause }).onConflictDoNothing({ target: knifeChanges.id });
      return;

    case "racked": {
      await started();
      const racks = await dayRacks(db, day.id);
      const asked = racks.find((x) => x.rack === e.rack);
      // Another iPad has since sent that rack to the chiller: this bird went on the next one.
      const rack = asked?.chilled && e.at > asked.chilled.at ? currentRack({ racks }).rack : e.rack;
      if (!Number.isInteger(rack) || rack < 1 || rack > 200) throw new ValidationError("That rack does not exist.");
      await db.insert(rackedBirds).values({ ...base, rack, rackedAt: at }).onConflictDoNothing({ target: rackedBirds.id });
      return;
    }

    case "rack_in": {
      const [saved] = await db.select({ id: chillEntries.id }).from(chillEntries).where(eq(chillEntries.id, e.id));
      if (saved) return;
      if (!Number.isInteger(e.birds) || e.birds < 1 || e.birds > 1000) throw new ValidationError("Check the number of birds on the rack.");
      if (!Number.isInteger(e.rack) || e.rack < 1 || e.rack > 200) throw new ValidationError("That rack does not exist.");
      try {
        await db.insert(chillEntries).values({ ...base, rack: e.rack, birds: e.birds, chilledAt: at });
      } catch (error) {
        if (isUniqueViolation(error)) throw new ValidationError(`Rack ${e.rack} is already in the chiller.`);
        throw error;
      }
      return;
    }

    case "room_temp":
      await db.insert(roomReadings).values({ ...base, readAt: at, temperatureC: temperature(e.temperatureC) }).onConflictDoNothing({ target: roomReadings.id });
      return;

    case "scald_temp":
      await started();
      await db.insert(scaldChecks).values({ ...base, checkedAt: at, temperatureC: temperature(e.temperatureC, 0, 100) }).onConflictDoNothing({ target: scaldChecks.id });
      return;

    case "probe":
      await db.insert(birdProbes).values({ ...base, stage: "chiller", probedAt: at, temperatureC: temperature(e.temperatureC) }).onConflictDoNothing({ target: birdProbes.id });
      return;

    case "undo": {
      const [person] = await db.select({ name: slaughterPeople.name }).from(slaughterPeople).where(eq(slaughterPeople.id, e.personId));
      const undone = { isCurrent: false, correctedBy: device.createdBy, correctedAt: at, correctionReason: `Undone by ${person.name}` };
      if (e.target === "done" || e.target === "racked" || e.target === "rack_in") {
        const table = { done: evisceratedBirds, racked: rackedBirds, rack_in: chillEntries }[e.target];
        if (e.target === "racked") {
          const [bird] = await db.select({ rack: rackedBirds.rack }).from(rackedBirds).where(and(eq(rackedBirds.id, e.targetId), eq(rackedBirds.isCurrent, true)));
          if (bird && (await dayRacks(db, day.id)).some((x) => x.rack === bird.rack && x.chilled)) throw new ValidationError(`Rack ${bird.rack} is already in the chiller, so its count stands.`);
        }
        await db.update(table).set(undone).where(and(eq(table.id, e.targetId), eq(table.slaughterDayId, day.id), eq(table.isCurrent, true)));
        return;
      }
      if (e.target === "fill") {
        const [bird] = await db.select({ id: slaughterBirds.id }).from(slaughterBirds).where(and(eq(slaughterBirds.coneFillId, e.targetId), eq(slaughterBirds.isCurrent, true)));
        if (bird) throw new ValidationError("That bird has already left the cone.");
        await db.update(coneFills).set(undone).where(and(eq(coneFills.id, e.targetId), eq(coneFills.slaughterDayId, day.id), eq(coneFills.isCurrent, true)));
        return;
      }
      const [bird] = await db
        .select({ id: slaughterBirds.id, isCurrent: slaughterBirds.isCurrent, cone: coneFills.cone })
        .from(slaughterBirds)
        .innerJoin(coneFills, eq(coneFills.id, slaughterBirds.coneFillId))
        .where(and(eq(slaughterBirds.id, e.targetId), eq(slaughterBirds.slaughterDayId, day.id)));
      if (!bird) throw new ValidationError("That bird could not be found.");
      if (!bird.isCurrent) return;
      mayAddBirds();
      if (await openFill(db, day.id, bird.cone)) throw new ValidationError(`Cone ${bird.cone} has another bird in it now.`);
      await db.update(slaughterBirds).set(undone).where(and(eq(slaughterBirds.id, bird.id), eq(slaughterBirds.isCurrent, true)));
      return;
    }
  }
}

/** The bird in a cone now, if there is one. */
async function openFill(db: Db, dayId: string, cone: number) {
  const [fill] = await db
    .select({ id: coneFills.id })
    .from(coneFills)
    .where(
      and(
        eq(coneFills.slaughterDayId, dayId),
        eq(coneFills.cone, cone),
        eq(coneFills.isCurrent, true),
        sql`not exists (select 1 from ${slaughterBirds} b where b.cone_fill_id = ${coneFills.id} and b.is_current)`,
      ),
    );
  return fill ?? null;
}

/** Finishes slaughter. Every cone must be empty, and a count that does not add up needs a reason. */
export async function finishAssistDay(db: Db, device: Device, input: { slaughterDayId: string; personId: string; note?: string | null }): Promise<void> {
  const day = await deviceDay(db, device, input.slaughterDayId);
  if (day.finishedAt) return;
  if (!(await isOnFarm(db, device.farmId, input.personId))) throw new ValidationError("That name is not on this farm's list.");
  const state = await dayState(db, day);
  if (state.cones.length) throw new ValidationError("There are still birds in the cones.");
  if (!state.fci || state.passed + state.rejected === 0) throw new ValidationError("No birds have been recorded yet.");
  const left = state.fci.birdsReceived - state.fci.deadOnArrival - state.passed - state.rejected;
  const note = input.note?.trim().slice(0, 500) || null;
  if (left !== 0 && !note) throw new ValidationError("The bird count does not add up. Say why before you finish.");
  await db
    .update(slaughterDays)
    .set({ finishedAt: new Date(), finishedBy: device.createdBy, finishedPersonId: input.personId, finishNote: note })
    .where(and(eq(slaughterDays.id, day.id), isNull(slaughterDays.finishedAt)));
  // The whole batch is done, as when slaughter is finished on the Slaughter page.
  if (left === 0 && day.batchId) await db.update(batches).set({ stage: "processed" }).where(and(eq(batches.id, day.batchId), eq(batches.farmId, device.farmId)));
}

/**
 * The clean room closes the day once slaughter has finished and every rack is in the chiller. Counts
 * that do not agree from the cones to the racks, or an iPad that has gone quiet, need a reason.
 */
export async function closeAssistDay(db: Db, device: Device, input: { slaughterDayId: string; personId: string; note?: string | null }): Promise<void> {
  const day = await deviceDay(db, device, input.slaughterDayId);
  if (day.closedAt) return;
  if (!(await isOnFarm(db, device.farmId, input.personId))) throw new ValidationError("That name is not on this farm's list.");
  if (!day.finishedAt) throw new ValidationError("The slaughter-man has not finished yet.");
  const { day: state, silent } = await getAssistState(db, device);
  if (!state || state.id !== day.id) throw new ValidationError("That day is no longer open on the iPads.");
  if (currentRack(state).birds) throw new ValidationError("There is still a rack to go into the chiller.");
  const { waitingToGut, waitingToRack } = processed(state);
  const note = input.note?.trim().slice(0, 500) || null;
  if ((waitingToGut !== 0 || waitingToRack !== 0 || silent.length) && !note) throw new ValidationError("The bird counts do not agree. Say why before you close the day.");
  await db
    .update(slaughterDays)
    .set({ closedAt: new Date(), closedPersonId: input.personId, closeNote: note })
    .where(and(eq(slaughterDays.id, day.id), isNull(slaughterDays.closedAt)));
}

/**
 * Staging only (the route checks): puts a finished practice day on an earlier free date, so another
 * can be run today. Nothing is deleted.
 */
export async function setPracticeDayAside(db: Db, device: Device, slaughterDayId: string): Promise<void> {
  const day = await deviceDay(db, device, slaughterDayId);
  if (!day.finishedAt) throw new ValidationError("Finish slaughter first.");
  const taken = new Set((await db.select({ date: slaughterDays.date }).from(slaughterDays).where(and(eq(slaughterDays.farmId, device.farmId), ne(slaughterDays.id, day.id)))).map((d) => d.date));
  let date = addDays(day.date, -2);
  while (taken.has(date)) date = addDays(date, -1);
  await db.update(slaughterDays).set({ date }).where(eq(slaughterDays.id, day.id));
  if (day.batchId) await db.update(batches).set({ stage: "pasture" }).where(and(eq(batches.id, day.batchId), eq(batches.farmId, device.farmId)));
}

/** The checks and finish recorded in Slaughter Assist, for the Slaughter page. */
export async function getAssistRecords(db: Db, actor: Actor, day: DayRow) {
  await resolveFarmScope(db, actor, day.farmId, { entity: "slaughter_day", entityId: day.id });
  const checks = await db
    .select({
      id: slaughterChecks.id,
      kind: slaughterChecks.kind,
      unit: slaughterChecks.unit,
      checkedAt: slaughterChecks.checkedAt,
      birdsSet: slaughterChecks.birdsSet,
      birdsReceived: slaughterChecks.birdsReceived,
      deadOnArrival: slaughterChecks.deadOnArrival,
      isCurrent: slaughterChecks.isCurrent,
      person: slaughterPeople.name,
    })
    .from(slaughterChecks)
    .leftJoin(slaughterPeople, eq(slaughterPeople.id, slaughterChecks.personId))
    .where(eq(slaughterChecks.slaughterDayId, day.id))
    .orderBy(asc(slaughterChecks.checkedAt));
  const [bleed] = await db
    .select({ shortest: sql<number | null>`min(extract(epoch from (${slaughterBirds.bledOutAt} - ${slaughterBirds.slaughteredAt})))::int`, class2: sql<number>`count(*) filter (where ${slaughterBirds.wasteClass} = 2)::int`, class3: sql<number>`count(*) filter (where ${slaughterBirds.wasteClass} = 3)::int` })
    .from(slaughterBirds)
    .where(and(eq(slaughterBirds.slaughterDayId, day.id), eq(slaughterBirds.isCurrent, true)));
  const [finisher] = day.finishedPersonId ? await db.select({ name: slaughterPeople.name }).from(slaughterPeople).where(eq(slaughterPeople.id, day.finishedPersonId)) : [];
  const sources = await db
    .select({ source: slaughterSources, person: slaughterPeople.name })
    .from(slaughterSources)
    .leftJoin(slaughterPeople, eq(slaughterPeople.id, slaughterSources.personId))
    .where(eq(slaughterSources.slaughterDayId, day.id))
    .orderBy(asc(slaughterSources.createdAt));
  const work = await db
    .select({
      id: evisceratedBirds.id,
      at: evisceratedBirds.doneAt,
      outcome: evisceratedBirds.outcome,
      parts: evisceratedBirds.parts,
      reason: evisceratedBirds.unfitReason,
      wasteClass: evisceratedBirds.wasteClass,
      vet: evisceratedBirds.vetInstructed,
      person: slaughterPeople.name,
    })
    .from(evisceratedBirds)
    .innerJoin(slaughterPeople, eq(slaughterPeople.id, evisceratedBirds.personId))
    .where(and(eq(evisceratedBirds.slaughterDayId, day.id), eq(evisceratedBirds.isCurrent, true)))
    .orderBy(asc(evisceratedBirds.doneAt));
  const knives = await db
    .select({ person: slaughterPeople.name, cause: knifeChanges.cause, times: sql<number>`count(*)::int` })
    .from(knifeChanges)
    .innerJoin(slaughterPeople, eq(slaughterPeople.id, knifeChanges.personId))
    .where(and(eq(knifeChanges.slaughterDayId, day.id), eq(knifeChanges.isCurrent, true)))
    .groupBy(slaughterPeople.name, knifeChanges.cause)
    .orderBy(asc(slaughterPeople.name));
  const room = await db
    .select({ id: roomReadings.id, at: roomReadings.readAt, temperatureC: roomReadings.temperatureC, person: slaughterPeople.name })
    .from(roomReadings)
    .leftJoin(slaughterPeople, eq(slaughterPeople.id, roomReadings.personId))
    .where(and(eq(roomReadings.slaughterDayId, day.id), eq(roomReadings.isCurrent, true)))
    .orderBy(asc(roomReadings.readAt));
  const scald = await db
    .select({ id: scaldChecks.id, at: scaldChecks.checkedAt, temperatureC: scaldChecks.temperatureC, person: slaughterPeople.name })
    .from(scaldChecks)
    .leftJoin(slaughterPeople, eq(slaughterPeople.id, scaldChecks.personId))
    .where(and(eq(scaldChecks.slaughterDayId, day.id), eq(scaldChecks.isCurrent, true)))
    .orderBy(asc(scaldChecks.checkedAt));
  const probes = await db
    .select({ id: birdProbes.id, at: birdProbes.probedAt, temperatureC: birdProbes.temperatureC, person: slaughterPeople.name })
    .from(birdProbes)
    .leftJoin(slaughterPeople, eq(slaughterPeople.id, birdProbes.personId))
    .where(and(eq(birdProbes.slaughterDayId, day.id), eq(birdProbes.isCurrent, true)))
    .orderBy(asc(birdProbes.probedAt));
  const [closer] = day.closedPersonId ? await db.select({ name: slaughterPeople.name }).from(slaughterPeople).where(eq(slaughterPeople.id, day.closedPersonId)) : [];
  return { work, knives, racks: await dayRacks(db, day.id), room, scald, probes, closedBy: closer?.name ?? null, checks, sources, shortestBleed: bleed.shortest, class2: bleed.class2, class3: bleed.class3, finishedBy: finisher?.name ?? null };
}
