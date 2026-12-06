import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { farms, users } from "@/db/schema";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  NotFoundError,
  correctBird,
  createPackagingDay,
  createSeason,
  createSlaughterDay,
  fridgeAlertRecipients,
  getPackagingDay,
  getSlaughterDay,
  listSlaughterDays,
  recordSlaughterRecords,
  removeSlaughterRecord,
  setSlaughterFinished,
} from ".";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let ops: Actor;
let farmA: string;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, b] = await db.insert(farms).values([{ name: "Alpha Farm" }, { name: "Bravo Farm" }]).returning();
  farmA = a.id;
  const rows = await db
    .insert(users)
    .values([
      { email: "owner@a.example", name: "Olive", role: "farm_owner", farmId: a.id },
      { email: "staff@a.example", name: "Sam", role: "farm_staff", farmId: a.id },
      { email: "owner@b.example", role: "farm_owner", farmId: b.id },
      { email: "ops@zmmc.example", role: "zmmc_ops" },
      { email: "admin@zmmc.example", role: "zmmc_admin" },
    ])
    .returning();
  owner = { userId: rows[0].id, role: "farm_owner", farmId: a.id };
  staff = { userId: rows[1].id, role: "farm_staff", farmId: a.id };
  ownerB = { userId: rows[2].id, role: "farm_owner", farmId: b.id };
  ops = { userId: rows[3].id, role: "zmmc_ops", farmId: null };
});

afterAll(async () => {
  await close();
});

const minsAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const bird = (m: number, extra: Partial<{ fit: boolean; unfitReason: "bruising" | "other"; unfitNote: string }> = {}) => ({
  id: randomUUID(),
  slaughteredAt: minsAgo(m),
  fit: true,
  ...extra,
});

describe("slaughter day and cold chain", () => {
  let seasonId: string;
  let dayId: string;

  it("staff start a slaughter day; one per date; other farms can't see it", async () => {
    seasonId = (await createSeason(db, owner, { year: 2027, name: "2027", makeCurrent: true })).id;
    dayId = (await createSlaughterDay(db, staff, { seasonId, date: "2027-04-13" })).id;
    await expect(createSlaughterDay(db, owner, { seasonId, date: "2027-04-13" })).rejects.toThrow(/already/);
    await expect(getSlaughterDay(db, ownerB, dayId)).rejects.toBeInstanceOf(NotFoundError);
    expect((await getSlaughterDay(db, ops, dayId)).day.id).toBe(dayId);
  });

  it("birds are stored once however often the phone resends; unfit birds need a reason", async () => {
    const birds = [bird(30), bird(29), bird(28, { fit: false, unfitReason: "bruising" })];
    const first = await recordSlaughterRecords(db, staff, { slaughterDayId: dayId, birds });
    expect(first.stored).toHaveLength(3);
    const again = await recordSlaughterRecords(db, staff, { slaughterDayId: dayId, birds });
    expect(again.stored).toHaveLength(3);

    await expect(recordSlaughterRecords(db, staff, { slaughterDayId: dayId, birds: [bird(27, { fit: false })] })).rejects.toThrow(/why/);
    await expect(
      recordSlaughterRecords(db, staff, { slaughterDayId: dayId, birds: [bird(27, { fit: false, unfitReason: "other" })] }),
    ).rejects.toThrow(/note/);
    // Nothing from a refused batch is saved.
    await expect(
      recordSlaughterRecords(db, staff, { slaughterDayId: dayId, birds: [bird(26)], chills: [{ id: randomUUID(), birds: 0, chilledAt: minsAgo(1) }] }),
    ).rejects.toThrow(/fridge/);
    await expect(recordSlaughterRecords(db, ownerB, { slaughterDayId: dayId, birds: [bird(5)] })).rejects.toBeInstanceOf(NotFoundError);

    const view = await getSlaughterDay(db, owner, dayId);
    expect(view.summary).toMatchObject({ total: 3, fit: 2, unfit: 1, byReason: [{ reason: "bruising", count: 1 }] });
    expect(view.summary.minutes).toBe(2);
  });

  it("a bird can be changed to unfit or removed, and the original is kept", async () => {
    const view = await getSlaughterDay(db, staff, dayId);
    const [a, b] = view.birds.filter((x) => x.fit);
    await correctBird(db, staff, { birdId: a.id, fit: false, unfitReason: "other", unfitNote: "Green tinge" });
    await expect(correctBird(db, staff, { birdId: a.id, fit: true })).rejects.toBeInstanceOf(NotFoundError);
    await expect(removeSlaughterRecord(db, staff, { kind: "bird", id: b.id, reason: "  " })).rejects.toThrow(/why/);
    await removeSlaughterRecord(db, staff, { kind: "bird", id: b.id, reason: "Tapped twice" });

    const after = await getSlaughterDay(db, staff, dayId);
    expect(after.birds).toHaveLength(4);
    expect(after.summary).toMatchObject({ total: 2, fit: 0, unfit: 2 });
    expect(after.birds.find((x) => x.id === b.id)).toMatchObject({ isCurrent: false, correctionReason: "Tapped twice" });
    expect(after.birds.find((x) => x.isCurrent && x.unfitReason === "other")?.unfitNote).toBe("Green tinge");
  });

  it("fridge entries add up, and readings flag a rise to 5 °C or more once it has cooled", async () => {
    await recordSlaughterRecords(db, staff, {
      slaughterDayId: dayId,
      chills: [
        { id: randomUUID(), birds: 1, chilledAt: minsAgo(20) },
        { id: randomUUID(), birds: 1, chilledAt: minsAgo(10) },
      ],
    });
    const cooling = await recordSlaughterRecords(db, staff, {
      slaughterDayId: dayId,
      readings: [
        { id: randomUUID(), readAt: minsAgo(240), temperatureC: 12.3 },
        { id: randomUUID(), readAt: minsAgo(180), temperatureC: 7.04 },
      ],
    });
    expect(cooling.alerts).toEqual([]);
    let view = await getSlaughterDay(db, staff, dayId);
    expect(view.chilled).toBe(2);
    expect(view.fridge.phase).toBe("cooling");
    expect(view.readings[1].temperatureC).toBe(7);

    const cold = { id: randomUUID(), readAt: minsAgo(120), temperatureC: 4.1 };
    const warm = { id: randomUUID(), readAt: minsAgo(60), temperatureC: 5 };
    const result = await recordSlaughterRecords(db, staff, { slaughterDayId: dayId, readings: [warm, cold] });
    expect(result.alerts.map((a) => a.id)).toEqual([warm.id]);
    // A resend doesn't alert twice.
    expect((await recordSlaughterRecords(db, staff, { slaughterDayId: dayId, readings: [warm] })).alerts).toEqual([]);

    view = await getSlaughterDay(db, staff, dayId);
    expect(view.fridge.phase).toBe("monitoring");
    expect(view.fridge.alertIds).toEqual([warm.id]);
    expect(view.readings.find((r) => r.id === warm.id)?.alertSentAt).not.toBeNull();
  });

  it("alerts go to the farm's owners and ZMMC ops", async () => {
    expect(await fridgeAlertRecipients(db, farmA)).toEqual({ owners: ["owner@a.example"], zmmc: ["ops@zmmc.example"], farmName: "Alpha Farm" });
  });

  it("finishing stops new birds, but readings carry on; it can be reopened", async () => {
    await setSlaughterFinished(db, staff, { slaughterDayId: dayId, finished: true });
    await expect(recordSlaughterRecords(db, staff, { slaughterDayId: dayId, birds: [bird(1)] })).rejects.toThrow(/finished/);
    const r = await recordSlaughterRecords(db, staff, { slaughterDayId: dayId, readings: [{ id: randomUUID(), readAt: minsAgo(0), temperatureC: 3 }] });
    expect(r.stored).toHaveLength(1);
    await setSlaughterFinished(db, owner, { slaughterDayId: dayId, finished: false });
    expect((await recordSlaughterRecords(db, staff, { slaughterDayId: dayId, birds: [bird(1)] })).stored).toHaveLength(1);

    const list = await listSlaughterDays(db, staff);
    expect(list[0]).toMatchObject({ birds: 3, unfit: 2 });
  });

  it("a packaging day links to its slaughter day and shows its bird counts", async () => {
    await expect(createPackagingDay(db, staff, { seasonId, date: "2027-04-12", slaughterDayId: dayId })).rejects.toThrow(/before/);
    const pd = await createPackagingDay(db, staff, { seasonId, date: "2027-04-14", slaughterDayId: dayId });
    const view = await getPackagingDay(db, staff, pd.id);
    expect(view.slaughter?.figures).toMatchObject({ total: 3, fit: 1, unfit: 2 });
  });
});
