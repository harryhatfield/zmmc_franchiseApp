import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { chillEntries, coneFills, deviceCodes, evisceratedBirds, farmDevices, farms, slaughterBirds, slaughterChecks, slaughterDays, slaughterSources, users } from "@/db/schema";
import { type AssistEvent, type BirdSource, currentRack, gutter, processed } from "@/lib/assist";
import { todayInLondon } from "@/lib/dates";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  type Device,
  addSlaughterPerson,
  checkIn,
  chooseBatch,
  closeAssistDay,
  correctBird,
  createBrood,
  createDeviceCode,
  createSeason,
  findDevice,
  finishAssistDay,
  getAssistRecords,
  getAssistSetup,
  getAssistState,
  getSlaughterDay,
  getSlaughterReport,
  listSlaughterDays,
  listBatches,
  pairDevice,
  recordAssistEvents,
  removeSlaughterPerson,
  removeSlaughterRecord,
  revokeDevice,
  setFsaApproval,
  setPracticeDayAside,
  slaughterDayFigures,
  splitBrood,
  startOtherSlaughter,
} from ".";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let ops: Actor;
let farmA: string;
let tom: string;
let ipad: Device;
let ipad2: Device;
let other: Device;
let batchIds: string[];

const pair = async (actor: Actor, name: string, farmId?: string) => (await pairDevice(db, (await createDeviceCode(db, actor, { farmId, deviceName: name })).code)).device;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, b] = await db.insert(farms).values([{ name: "Alpha Farm" }, { name: "Bravo Farm" }]).returning();
  farmA = a.id;
  const rows = await db
    .insert(users)
    .values([
      { email: "owner@a.example", role: "farm_owner", farmId: a.id },
      { email: "staff@a.example", role: "farm_staff", farmId: a.id },
      { email: "owner@b.example", role: "farm_owner", farmId: b.id },
      { email: "ops@zmmc.example", role: "zmmc_ops" },
    ])
    .returning();
  owner = { userId: rows[0].id, role: "farm_owner", farmId: a.id };
  staff = { userId: rows[1].id, role: "farm_staff", farmId: a.id };
  ownerB = { userId: rows[2].id, role: "farm_owner", farmId: b.id };
  ops = { userId: rows[3].id, role: "zmmc_ops", farmId: null };
  tom = (await addSlaughterPerson(db, owner, { name: " Tom " })).id;
  ipad = await pair(owner, "iPad 1");
  ipad2 = await pair(ops, "iPad 2", farmA);
  other = await pair(ownerB, "Other farm");
  const season = await createSeason(db, owner, { year: 2027, name: "2027", makeCurrent: true });
  const brood = await createBrood(db, owner, { seasonId: season.id, breed: "hubbard_787", chicksDelivered: 540, arrivalDate: "2026-10-01", broodingDays: 14 });
  await splitBrood(db, owner, { broodId: brood.id, splitDate: "2026-10-15", batches: [{ chicksPlaced: 270, growOutWeeks: 9 }, { chicksPlaced: 270, growOutWeeks: 10 }] });
  batchIds = (await listBatches(db, owner, { seasonId: season.id })).map((x) => x.id);
});
afterAll(async () => close());

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
const ev = <T extends AssistEvent["type"]>(type: T, seconds: number, rest: Omit<Extract<AssistEvent, { type: T }>, "type" | "id" | "at" | "personId">) =>
  ({ type, id: randomUUID(), at: ago(seconds), personId: tom, ...rest }) as unknown as AssistEvent;
const send = (dayId: string, events: AssistEvent[], device = ipad) => recordAssistEvents(db, device, { slaughterDayId: dayId, events });
const dayNow = async (device = ipad) => (await getAssistState(db, device)).day!;

describe("setting up an iPad", () => {
  it("only the farm owner or ZMMC can", async () => {
    await expect(createDeviceCode(db, staff, { deviceName: "x" })).rejects.toThrow(/owner/);
    await expect(getAssistSetup(db, staff)).rejects.toThrow(/owner/);
    await expect(addSlaughterPerson(db, staff, { name: "x" })).rejects.toThrow(/owner/);
    await expect(createDeviceCode(db, ownerB, { farmId: farmA, deviceName: "x" })).rejects.toThrow();
  });
  it("a code works once, and not after ten minutes", async () => {
    const { code } = await createDeviceCode(db, owner, { deviceName: "iPad 3" });
    const { token, device } = await pairDevice(db, `${code.slice(0, 4)} ${code.slice(4)}`);
    expect((await findDevice(db, token))?.id).toBe(device.id);
    await expect(pairDevice(db, code)).rejects.toThrow(/wrong or has run out/);
    const late = await createDeviceCode(db, owner, { deviceName: "iPad 4" });
    await db.update(deviceCodes).set({ expiresAt: new Date(Date.now() - 1000) });
    await expect(pairDevice(db, late.code)).rejects.toThrow(/run out/);
    await expect(revokeDevice(db, ownerB, { deviceId: device.id })).rejects.toThrow();
    await revokeDevice(db, owner, { deviceId: device.id });
    expect(await findDevice(db, token)).toBeNull();
    expect(await findDevice(db, undefined)).toBeNull();
  });
  it("keeps the code and token as hashes only", async () => {
    const { code } = await createDeviceCode(db, owner, { deviceName: "iPad 5" });
    const { token } = await pairDevice(db, code);
    const all = JSON.stringify([await db.select().from(deviceCodes), await db.select().from(farmDevices)]);
    expect(all).not.toContain(code);
    expect(all).not.toContain(token);
  });
  it("names must be different, and can be taken off", async () => {
    await expect(addSlaughterPerson(db, owner, { name: "tom" })).rejects.toThrow(/already/);
    const jess = await addSlaughterPerson(db, owner, { name: "Jess" });
    await expect(removeSlaughterPerson(db, ownerB, { personId: jess.id })).rejects.toThrow();
    await removeSlaughterPerson(db, owner, { personId: jess.id });
    expect((await getAssistSetup(db, owner)).people.map((p) => p.name)).toEqual(["Tom"]);
  });
});

describe("a slaughter day on the iPads", () => {
  let dayId: string;
  beforeEach(async () => {
    // A fresh day for each test: earlier ones are put on another date.
    const rows = await db.select().from(slaughterDays).where(eq(slaughterDays.date, todayInLondon()));
    for (const [i, r] of rows.entries()) await db.update(slaughterDays).set({ date: `2020-01-${String(1 + i + (await db.select().from(slaughterDays)).length).padStart(2, "0")}`, finishedAt: new Date(), finishedBy: owner.userId }).where(eq(slaughterDays.id, r.id));
    await chooseBatch(db, ipad, batchIds[0]);
    dayId = (await dayNow()).id;
  });
  const checks = () => [ev("stunner", 400, { unit: "main", ok: true }), ev("fci", 390, { birdsReceived: 3, deadOnArrival: 1 })];

  it("starts with a batch from this farm, changeable until the first bird", async () => {
    await expect(chooseBatch(db, other, batchIds[0])).rejects.toThrow(/Choose a batch/);
    await send(dayId, checks());
    await chooseBatch(db, ipad2, batchIds[1]);
    expect(await dayNow()).toMatchObject({ id: dayId, batch: { code: "0227" }, fci: null, stunner: { ok: true } });
    await send(dayId, [ev("fci", 300, { birdsReceived: 3, deadOnArrival: 1 }), ev("fill", 200, { cone: 1 })]);
    await expect(chooseBatch(db, ipad, batchIds[0])).rejects.toThrow(/has started/);
  });

  it("will not bleed a bird before the stunner check and the FCI, or after a fault", async () => {
    const early = await send(dayId, [ev("fill", 300, { cone: 1 }), ...checks()]);
    expect(early.problems[0].error).toMatch(/stunner/);
    expect(early.stored).toHaveLength(2);
    const r = await send(dayId, [ev("stunner", 200, { unit: "main", ok: false }), ev("fill", 150, { cone: 1 }), ev("stunner", 100, { unit: "backup", ok: true }), ev("fill", 50, { cone: 1 })]);
    expect(r.problems.map((p) => p.error)).toEqual([expect.stringMatching(/stunner/)]);
    expect((await dayNow()).cones).toHaveLength(1);
  });

  it("holds every bird for 90 seconds", async () => {
    const fill = ev("fill", 89, { cone: 2 });
    await send(dayId, [...checks(), fill]);
    expect((await send(dayId, [ev("out", 0, { fillId: fill.id, reject: null })])).problems[0].error).toMatch(/90 seconds/);
    const old = ev("fill", 200, { cone: 3 });
    expect((await send(dayId, [old, ev("out", 110, { fillId: old.id, reject: null })])).problems).toEqual([]);
    expect(await dayNow()).toMatchObject({ passed: 1, cones: [{ cone: 2 }] });
  });

  it("a resend changes nothing, and two iPads cannot count one bird twice", async () => {
    const fill = ev("fill", 200, { cone: 1 });
    const out = ev("out", 100, { fillId: fill.id, reject: null });
    const all = [...checks(), fill, out];
    await send(dayId, all);
    expect((await send(dayId, all)).stored).toHaveLength(4);
    expect((await send(dayId, [ev("out", 90, { fillId: fill.id, reject: null })], ipad2)).problems[0].error).toMatch(/another iPad/);
    expect((await send(dayId, [ev("fill", 80, { cone: 4 })], ipad2)).problems).toEqual([]);
    expect((await send(dayId, [ev("fill", 70, { cone: 4 })], ipad)).problems[0].error).toMatch(/already has a bird/);
    expect(await dayNow()).toMatchObject({ passed: 1, rejected: 0 });
  });

  it("two iPads sending at the same moment still count each bird once", async () => {
    const fill = ev("fill", 200, { cone: 1 });
    await send(dayId, [...checks(), fill]);
    const results = await Promise.all([ipad, ipad2, ipad, ipad2].map((d) => send(dayId, [ev("out", 60, { fillId: fill.id, reject: null })], d)));
    expect(results.flatMap((r) => r.stored)).toHaveLength(1);
    expect((await dayNow()).passed).toBe(1);
  });

  it("sets the class of a reject itself", async () => {
    const [a, b, c] = [1, 2, 3].map((cone) => ev("fill", 200, { cone }));
    await send(dayId, [
      ...checks(), a, b, c,
      ev("out", 100, { fillId: a.id, reject: { reason: "bruising", vet: false } }),
      ev("out", 99, { fillId: b.id, reject: { reason: "bruising", vet: true } }),
      ev("out", 98, { fillId: c.id, reject: { reason: "abscess_infection", vet: false } }),
    ]);
    const [day] = await db.select().from(slaughterDays).where(eq(slaughterDays.id, dayId));
    expect(await getAssistRecords(db, owner, day)).toMatchObject({ class2: 2, class3: 1, shortestBleed: 100 });
    await expect(getAssistRecords(db, ownerB, day)).rejects.toThrow();
    // The farm's Slaughter page counts the same birds.
    const page = await getSlaughterDay(db, owner, dayId);
    expect(page.summary).toMatchObject({ total: 3, fit: 0, unfit: 3 });
    expect(page.birds[0].byName).toBe("Tom");
  });

  it("the inspector's report accounts for every bird, and shows problems and corrections", async () => {
    const [a, b] = [1, 2].map((cone) => ev("fill", 380, { cone }));
    const twice = ev("racked", 150, { rack: 1 });
    await send(dayId, [
      ev("stunner", 400, { unit: "main", ok: true }),
      ev("fci", 390, { birdsReceived: 4, deadOnArrival: 1 }),
      a, b,
      ev("out", 280, { fillId: a.id, reject: null }),
      ev("out", 279, { fillId: b.id, reject: { reason: "bruising", vet: false } }),
      ev("done", 200, { reject: { reason: "broken_bone", vet: false, parts: ["Wing"] } }),
      ev("knife", 190, { cause: "reject" }),
      ev("room_temp", 185, { temperatureC: 12.4 }),
      ev("racked", 180, { rack: 1 }), twice,
      ev("undo", 140, { target: "racked", targetId: twice.id }),
      ev("rack_in", 100, { rack: 1, birds: 1 }),
      ev("chiller_temp", 90, { temperatureC: 3.6 }),
      ev("chiller_temp", 60, { temperatureC: 4.6 }),
      ev("probe", 50, { temperatureC: 3.1 }),
      ev("chiller_temp", 20, { temperatureC: 3.8 }),
    ]);
    const r = await getSlaughterReport(db, owner, dayId);
    expect(r.counts).toEqual([
      { label: "Dead on arrival", birds: 1, went: "Class 2" },
      { label: "Rejected at slaughter", birds: 1, went: "Class 3" },
      { label: "Into the chiller", birds: 1, went: "1 rack" },
    ]);
    // One live bird was never put in a cone.
    expect(r).toMatchObject({ received: 4, unaccounted: 1, partials: 1, slaughter: { birds: 2, shortest: 100 }, chill: { alerts: 1 } });
    expect(r.checks.find((c) => c.check === "Knife changes, Tom")).toMatchObject({ ok: true, result: "1 in 1 bird: 0 after 5 birds, 1 after a reject" });
    expect(r.checks.find((c) => c.check === "Chiller since")).toMatchObject({ ok: false, result: "Above once, highest 4.6 °C" });
    expect(r.issues.map((i) => `${i.what} | ${i.done}`)).toEqual([
      expect.stringMatching(/entries made without signal \| Kept on the iPad or phone/),
      expect.stringMatching(/^Bird onto rack 1\. Tom \| Taken off .*Undone by Tom\. The first entry is kept\.$/),
      expect.stringMatching(/^Chiller at 4\.6 °C after it had cooled\. Tom \| Bird probed at 3\.1 °C.*Chiller back to 3\.8 °C/),
    ]);
    // Every record is in the log, the corrected one too, in the order it happened.
    expect(r.log).toHaveLength(16);
    expect(r.log.map((e) => e.at)).toEqual([...r.log.map((e) => e.at)].sort());
    expect(r.log.filter((e) => e.flag).map((e) => e.flag)).toEqual(["corrected", "problem"]);
    await expect(getSlaughterReport(db, ownerB, dayId)).rejects.toThrow();
  });

  it("counts the slaughter-man's knife apart from evisceration, and reports the scald tank", async () => {
    const [a, b] = [1, 2].map((cone) => ev("fill", 380, { cone }));
    const early = await send(dayId, [ev("scald_temp", 395, { temperatureC: 53 })]);
    expect(early.problems[0].error).toMatch(/FCI/);
    const taps = [a, ev("knife", 375, { cause: "contaminated" }), { ...b, at: new Date(Date.parse(b.at) + 10_000).toISOString() }, ev("scald_temp", 370, { temperatureC: 55.2 }), ev("scald_temp", 300, { temperatureC: 53.1 })];
    await send(dayId, [...checks(), ...taps]);
    expect((await send(dayId, taps)).problems).toEqual([]);
    expect((await send(dayId, [ev("scald_temp", 290, { temperatureC: 101 })])).problems[0].error).toMatch(/temperature/);
    expect(await dayNow()).toMatchObject({ cutKnife: { since: 1 }, scald: { temperatureC: 53.1 }, evisceration: [] });
    const r = await getSlaughterReport(db, owner, dayId);
    expect(r.checks.find((c) => c.check === "Slaughter knife")).toMatchObject({ ok: true, result: "1 in 2 birds: 0 after 50 birds, 1 sooner" });
    expect(r.checks.some((c) => c.check.startsWith("Knife changes"))).toBe(false);
    expect(r.checks.find((c) => c.check === "Scald tank")).toMatchObject({ ok: false, result: expect.stringMatching(/^53\.1 to 55\.2 °C, 2 checks/) });
    expect(r.issues.map((i) => `${i.what} | ${i.done}`)).toContainEqual(expect.stringMatching(/^Scald tank at 55\.2 °C\. Tom \| Back to 53\.1 °C/));
    const [day] = await db.select().from(slaughterDays).where(eq(slaughterDays.id, dayId));
    expect(await getAssistRecords(db, owner, day)).toMatchObject({ scald: [{ temperatureC: 55.2 }, { temperatureC: 53.1 }], knives: [{ person: "Tom", cause: "contaminated", times: 1 }] });
  });

  it("undo keeps the first entry, with who and why", async () => {
    const fill = ev("fill", 200, { cone: 1 });
    const out = ev("out", 100, { fillId: fill.id, reject: null });
    await send(dayId, [...checks(), fill, out, ev("undo", 95, { target: "out", targetId: out.id })]);
    expect(await dayNow()).toMatchObject({ passed: 0, cones: [{ fillId: fill.id }] });
    const again = ev("out", 80, { fillId: fill.id, reject: null });
    await send(dayId, [again]);
    const rows = await db.select().from(slaughterBirds).where(eq(slaughterBirds.coneFillId, fill.id));
    expect(rows.find((r) => r.id === out.id)).toMatchObject({ isCurrent: false, correctionReason: "Undone by Tom" });
    expect(rows).toHaveLength(2);
    expect((await send(dayId, [ev("undo", 70, { target: "fill", targetId: fill.id })])).problems[0].error).toMatch(/already left/);
  });

  it("changes made on the Slaughter page do not put a bird back in a cone", async () => {
    const [a, b] = [1, 2].map((cone) => ev("fill", 200, { cone }));
    const [outA, outB] = [a, b].map((f) => ev("out", 100, { fillId: f.id, reject: null }));
    await send(dayId, [...checks(), a, b, outA, outB]);
    await correctBird(db, owner, { birdId: outA.id, fit: false, unfitReason: "abscess_infection" });
    await removeSlaughterRecord(db, owner, { kind: "bird", id: outB.id, reason: "Tapped twice" });
    expect(await dayNow()).toMatchObject({ passed: 0, rejected: 1, cones: [] });
    const [row] = (await db.select().from(slaughterBirds).where(eq(slaughterBirds.coneFillId, a.id))).filter((r) => r.isCurrent);
    expect(row).toMatchObject({ wasteClass: 2, personId: tom });
    expect(row.bledOutAt).not.toBeNull();
  });

  it("another farm's iPad cannot read or write the day", async () => {
    await expect(send(dayId, checks(), other)).rejects.toThrow(/not found/);
    await expect(finishAssistDay(db, other, { slaughterDayId: dayId, personId: tom })).rejects.toThrow(/not found/);
    expect((await getAssistState(db, other)).day).toBeNull();
    const stranger = (await addSlaughterPerson(db, ownerB, { name: "Zed" })).id;
    const r = await send(dayId, [{ ...checks()[0], personId: stranger }]);
    expect(r.problems[0].error).toMatch(/not on this farm/);
    expect((await db.select().from(coneFills).where(eq(coneFills.slaughterDayId, dayId))).length).toBe(0);
  });

  it("finishes only when the cones are empty and the count is explained", async () => {
    const [a, b] = [1, 2].map((cone) => ev("fill", 300, { cone }));
    await send(dayId, [...checks(), a, b, ev("out", 200, { fillId: a.id, reject: null })]);
    const finish = (note?: string) => finishAssistDay(db, ipad, { slaughterDayId: dayId, personId: tom, note });
    await expect(finish()).rejects.toThrow(/still birds/);
    await send(dayId, [ev("undo", 190, { target: "fill", targetId: b.id })]);
    await expect(finish()).rejects.toThrow(/does not add up/);
    await finish("Miscounted");
    expect((await dayNow()).finishedAt).not.toBeNull();
    // A tap made before the finish on an iPad with no signal still counts. A later one does not.
    expect((await send(dayId, [ev("fill", 100, { cone: 5 })], ipad2)).problems).toEqual([]);
    await db.update(slaughterDays).set({ finishedAt: new Date(Date.now() - 60_000) }).where(eq(slaughterDays.id, dayId));
    expect((await send(dayId, [ev("fill", 1, { cone: 4 })])).problems[0].error).toMatch(/finished/);
    await setPracticeDayAside(db, ipad, dayId);
    expect((await getAssistState(db, ipad)).day).toBeNull();
  });

  describe("evisceration and the clean room", () => {
    const bird = (seconds: number, reject: Extract<AssistEvent, { type: "done" }>["reject"] = null) => ev("done", seconds, { reject });
    const passOne = async (cone: number) => {
      const fill = ev("fill", 300, { cone });
      expect((await send(dayId, [fill, ev("out", 200, { fillId: fill.id, reject: null })])).problems).toEqual([]);
    };

    it("wait for the FCI, and are for this farm's iPads only", async () => {
      const early = await send(dayId, [bird(10), ev("racked", 9, { rack: 1 })]);
      expect(early.problems).toHaveLength(2);
      await expect(send(dayId, [bird(10)], other)).rejects.toThrow(/not found/);
    });

    it("counts birds and knife changes for each person across iPads, once each", async () => {
      const ellie = (await addSlaughterPerson(db, owner, { name: `Ellie ${randomUUID().slice(0, 4)}` })).id;
      const mine = [bird(100), bird(99, { parts: ["Leg", "Wing"], reason: "bruising", vet: false }), ev("knife", 98, { cause: "reject" }), bird(97)];
      const hers = [bird(96), bird(95, { parts: null, reason: "abscess_infection", vet: false })].map((e) => ({ ...e, personId: ellie }));
      await send(dayId, [...checks(), ...mine]);
      await send(dayId, hers, ipad2);
      expect((await send(dayId, mine)).problems).toEqual([]);
      const day = await dayNow();
      expect(gutter(day, tom)).toMatchObject({ done: 3, partials: 1, rejected: 0, since: 1, rejectsSince: 0 });
      expect(gutter(day, ellie)).toMatchObject({ done: 1, rejected: 1, since: 2, rejectsSince: 1, changedAt: null });
      const rows = await db.select().from(evisceratedBirds).where(eq(evisceratedBirds.slaughterDayId, dayId));
      expect(rows.map((r) => r.wasteClass).filter(Boolean).sort()).toEqual([2, 3]);
      await send(dayId, [ev("undo", 90, { target: "done", targetId: mine[3].id })]);
      expect(gutter(await dayNow(), tom)).toMatchObject({ done: 2, since: 0 });
    });

    it("refuses a part reject with no part", async () => {
      expect((await send(dayId, [...checks(), bird(10, { parts: [], reason: "bruising", vet: false })])).problems[0].error).toMatch(/which part/);
    });

    it("a rack goes into the chiller once, and birds tapped late on another iPad go on the next", async () => {
      await send(dayId, [...checks(), ev("racked", 100, { rack: 1 }), ev("racked", 99, { rack: 1 })]);
      const into = ev("rack_in", 90, { rack: 1, birds: 2 });
      await send(dayId, [into]);
      expect((await send(dayId, [ev("rack_in", 89, { rack: 1, birds: 2 })], ipad2)).problems[0].error).toMatch(/already in the chiller/);
      // One tapped before the rack went in, one after: iPad 2 had not heard that it had gone.
      const [before, after] = [ev("racked", 95, { rack: 1 }), ev("racked", 80, { rack: 1 })];
      await send(dayId, [before, after], ipad2);
      const day = await dayNow();
      expect(day.racks).toMatchObject([{ rack: 1, birds: 3, chilled: { birds: 2 } }, { rack: 2, birds: 1, chilled: null }]);
      expect(currentRack(day).rack).toBe(2);
      expect((await send(dayId, [ev("undo", 70, { target: "racked", targetId: before.id })])).problems[0].error).toMatch(/count stands/);
      // The farm's Slaughter page shows the same rack going into the fridge.
      expect(await getSlaughterDay(db, owner, dayId)).toMatchObject({ chilled: 2, chills: [{ birds: 2, byName: "Tom" }] });
      await send(dayId, [ev("undo", 60, { target: "rack_in", targetId: into.id })]);
      expect(currentRack(await dayNow())).toMatchObject({ rack: 1, birds: 3 });
      const [kept] = await db.select().from(chillEntries).where(eq(chillEntries.id, into.id));
      expect(kept).toMatchObject({ isCurrent: false, correctionReason: "Undone by Tom" });
    });

    it("raises one alert when the chiller goes back above 4 °C", async () => {
      await send(dayId, checks());
      const temps = [6, 3.9, 4.2].map((temperatureC, i) => ev("chiller_temp", 100 - i, { temperatureC }));
      expect((await send(dayId, temps)).alerts).toMatchObject([{ temperatureC: 4.2 }]);
      expect((await send(dayId, temps)).alerts).toEqual([]);
      expect((await send(dayId, [ev("room_temp", 5, { temperatureC: 99 })])).problems[0].error).toMatch(/temperature/);
      await send(dayId, [ev("room_temp", 5, { temperatureC: 12.4 }), ev("probe", 4, { temperatureC: 3.6 })]);
      expect(await dayNow()).toMatchObject({ room: { temperatureC: 12.4 }, probe: { temperatureC: 3.6 }, chiller: [{ temperatureC: 6 }, { temperatureC: 3.9 }, { temperatureC: 4.2 }] });
    });

    it("closes when every rack is in, and asks why if birds are missing", async () => {
      const close = (note?: string) => closeAssistDay(db, ipad, { slaughterDayId: dayId, personId: tom, note });
      await send(dayId, checks());
      await passOne(1);
      await passOne(2);
      await expect(close()).rejects.toThrow(/has not finished/);
      await finishAssistDay(db, ipad, { slaughterDayId: dayId, personId: tom });
      await send(dayId, [bird(90), bird(89, { parts: null, reason: "bruising", vet: false }), ev("racked", 80, { rack: 1 })]);
      await expect(close()).rejects.toThrow(/still a rack/);
      await send(dayId, [ev("rack_in", 70, { rack: 1, birds: 2 })]);
      await expect(close()).rejects.toThrow(/do not agree/);
      await close("Miscounted");
      const day = await dayNow();
      expect(day.closedAt).not.toBeNull();
      expect(processed(day)).toMatchObject({ done: 1, rejected: 1, chilled: 2, waitingToRack: -1 });
      // Packing starts from the birds left after evisceration.
      expect(await slaughterDayFigures(db, dayId)).toMatchObject({ total: 2, fit: 1, unfit: 1 });
      const [row] = await db.select().from(slaughterDays).where(eq(slaughterDays.id, dayId));
      expect(await getAssistRecords(db, owner, row)).toMatchObject({ closedBy: "Tom", racks: [{ rack: 1 }], work: [{ outcome: "complete" }, { outcome: "rejected", wasteClass: 3 }] });
      // Practice only, so batch 1 is on pasture again for the other tests.
      await setPracticeDayAside(db, ipad, dayId);
    });
  });

  describe("birds that are not a batch", () => {
    const hill: BirdSource = {
      ownBirds: false, farmName: "Hill Farm", cph: "98/765/4321", address: "1 Lane, RG1 1AA", producerName: "Pat", producerPhone: "01234 567890", vetPractice: "Town Vets",
      batchRef: "House 2", breed: "Ross 308", ageWeeks: 9, birdsSet: 300, medicines: null, withdrawalEnded: null, salmonella: "negative", salmonellaTestedOn: "2026-01-02", healthNotes: null,
    };
    const start = (change: Partial<BirdSource> = {}) => startOtherSlaughter(db, ipad, { personId: tom, source: { ...hill, ...change } });
    const admin: Actor = { userId: "", role: "zmmc_admin", farmId: null };
    beforeAll(async () => {
      const [u] = await db.insert(users).values({ email: "admin@zmmc.example", role: "zmmc_admin" }).returning();
      admin.userId = u.id;
    });
    const approve = (approvalNumber: string | null) => setFsaApproval(db, admin, { farmId: farmA, approvalNumber });

    it("only a ZMMC admin can mark a site as approved", async () => {
      for (const actor of [owner, staff, ops]) await expect(setFsaApproval(db, actor, { farmId: farmA, approvalNumber: "1234" })).rejects.toThrow(/ZMMC admin/);
      expect((await approve(" 1234 ")).fsaApprovalNumber).toBe("1234");
      expect((await approve("")).fsaApprovalNumber).toBeNull();
    });

    it("another farm's birds need an approved site; the farm's own do not", async () => {
      await approve(null);
      await expect(start()).rejects.toThrow(/FSA approved/);
      expect((await dayNow()).batch?.code).toBe("0127");
      await start({ ownBirds: true, farmName: "Somewhere else" });
      expect((await dayNow()).batch).toMatchObject({ code: "House 2", source: { ownBirds: true, farmName: "Alpha Farm", producerName: null } });
    });

    it("carries the typed FCI through the day and onto the farm's record", async () => {
      await approve("1234");
      await send(dayId, [ev("stunner", 400, { unit: "main", ok: true }), ev("fci", 395, { birdsReceived: 5, deadOnArrival: 0 })]);
      await start({ healthNotes: "Lame birds" });
      expect(await dayNow()).toMatchObject({ id: dayId, fci: null, batch: { birdsSet: 300, source: { farmName: "Hill Farm" } } });
      const fill = ev("fill", 200, { cone: 1 });
      await send(dayId, [ev("fci", 300, { birdsReceived: 1, deadOnArrival: 0 }), fill, ev("out", 100, { fillId: fill.id, reject: null })]);
      const fci = (await db.select().from(slaughterChecks).where(eq(slaughterChecks.slaughterDayId, dayId))).find((c) => c.kind === "fci" && c.isCurrent);
      expect(fci).toMatchObject({ birdsSet: 300, confirmed: [expect.stringMatching(/signed by the producer/), expect.any(String), expect.stringMatching(/vet/), expect.stringMatching(/Campylobacter and water/)] });
      await expect(start({ batchRef: "House 3" })).rejects.toThrow(/has started/);
      await finishAssistDay(db, ipad, { slaughterDayId: dayId, personId: tom });
      const [day] = await db.select().from(slaughterDays).where(eq(slaughterDays.id, dayId));
      expect((await getAssistRecords(db, owner, day)).sources).toMatchObject([{ person: "Tom", source: { farmName: "Hill Farm", siteApprovalNumber: "1234" } }]);
      expect((await listSlaughterDays(db, owner)).find((d) => d.day.id === dayId)).toMatchObject({ batchCode: "House 2", otherFarm: "Hill Farm" });
    });

    it("keeps what was typed before when it is changed, or a batch is picked instead", async () => {
      await approve("1234");
      await start();
      await start({ batchRef: "House 3" });
      await chooseBatch(db, ipad, batchIds[1]);
      expect((await dayNow()).batch).toMatchObject({ code: "0227", source: null });
      const rows = await db.select().from(slaughterSources).where(eq(slaughterSources.slaughterDayId, dayId));
      expect(rows.map((r) => [r.batchRef, r.isCurrent])).toEqual([["House 2", false], ["House 3", false]]);
    });

    it("starts a day when there is none, for this farm only", async () => {
      await approve("1234");
      await db.update(slaughterDays).set({ date: "2019-01-01", finishedAt: new Date() }).where(eq(slaughterDays.id, dayId));
      await start();
      expect((await dayNow()).batch?.source?.farmName).toBe("Hill Farm");
      expect((await getAssistState(db, other)).day).toBeNull();
      await expect(startOtherSlaughter(db, other, { personId: tom, source: hill })).rejects.toThrow(/not on this farm/);
    });
  });

  it("shows who is on which station, on this farm only", async () => {
    await checkIn(db, ipad, { station: "slaughter", personId: tom });
    await checkIn(db, other, { station: "slaughter", personId: tom });
    expect((await getAssistState(db, ipad2)).presence).toEqual([{ station: "slaughter", personId: tom, thisDevice: false }]);
    expect((await getAssistState(db, other)).presence).toEqual([]);
  });
});
