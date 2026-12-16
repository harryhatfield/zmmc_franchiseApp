import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { auditLog, batches, broods, farms, mortalityEntries, seasons, tickets, users } from "@/db/schema";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  NotFoundError,
  getFarm,
  getTicket,
  listBatches,
  listFarmTickets,
  listFarms,
  listMortality,
  listSeasons,
  listTicketQueue,
} from ".";

let db: Db;
let close: () => Promise<void>;

let farmA: string;
let farmB: string;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let ops: Actor;
let broodA: string;
let broodB: string;
let batchA: string;
let batchB: string;
let ticketB: string;

beforeAll(async () => {
  ({ db, close } = await createTestDb());

  [{ id: farmA }, { id: farmB }] = await db
    .insert(farms)
    .values([{ name: "Berkshire Broilers" }, { name: "Hampton Estate" }])
    .returning({ id: farms.id });

  const [opsRow, ownerRow, staffRow, ownerBRow] = await db
    .insert(users)
    .values([
      { email: "ops@example.com", role: "zmmc_ops" },
      { email: "owner-a@example.com", role: "farm_owner", farmId: farmA },
      { email: "staff-a@example.com", role: "farm_staff", farmId: farmA },
      { email: "owner-b@example.com", role: "farm_owner", farmId: farmB },
    ])
    .returning();
  ops = { userId: opsRow.id, role: "zmmc_ops", farmId: null };
  owner = { userId: ownerRow.id, role: "farm_owner", farmId: farmA };
  staff = { userId: staffRow.id, role: "farm_staff", farmId: farmA };
  ownerB = { userId: ownerBRow.id, role: "farm_owner", farmId: farmB };

  const [seasonA2026, seasonA2027, seasonB2027] = await db
    .insert(seasons)
    .values([
      { farmId: farmA, year: 2026, name: "2026", status: "closed", createdBy: owner.userId },
      { farmId: farmA, year: 2027, name: "2027", status: "active", createdBy: owner.userId },
      { farmId: farmB, year: 2027, name: "2027", status: "active", createdBy: ownerB.userId },
    ])
    .returning();

  const broodRows = await db
    .insert(broods)
    .values([
      { farmId: farmA, seasonId: seasonA2026.id, code: "2026-01", breed: "hubbard_787", chicksDelivered: 660, arrivalDate: "2026-01-26", status: "split", splitDate: "2026-02-09", createdBy: owner.userId },
      { farmId: farmA, seasonId: seasonA2027.id, code: "2027-01", breed: "hubbard_787", chicksDelivered: 660, arrivalDate: "2027-01-26", status: "split", splitDate: "2027-02-09", createdBy: owner.userId },
      { farmId: farmB, seasonId: seasonB2027.id, code: "2027-01", breed: "hubbard_757", chicksDelivered: 660, arrivalDate: "2027-01-26", status: "split", splitDate: "2027-02-09", createdBy: ownerB.userId },
    ])
    .returning();
  broodA = broodRows[1].id;
  broodB = broodRows[2].id;

  const inserted = await db
    .insert(batches)
    .values([
      { farmId: farmA, seasonId: seasonA2026.id, broodId: broodRows[0].id, code: "A-2026-01", breed: "hubbard_787", chicksPlaced: 330, growOutWeeks: 9, createdBy: owner.userId },
      { farmId: farmA, seasonId: seasonA2027.id, broodId: broodA, code: "A-2027-01", breed: "hubbard_787", chicksPlaced: 330, growOutWeeks: 9, createdBy: owner.userId },
      { farmId: farmB, seasonId: seasonB2027.id, broodId: broodB, code: "B-2027-01", breed: "hubbard_757", chicksPlaced: 330, growOutWeeks: 9, createdBy: ownerB.userId },
    ])
    .returning();
  batchA = inserted[1].id;
  batchB = inserted[2].id;

  await db.insert(mortalityEntries).values([
    { farmId: farmA, broodId: broodA, batchId: batchA, date: "2027-02-01", count: 3, cause: "heat", createdBy: staff.userId },
    { farmId: farmB, broodId: broodB, batchId: batchB, date: "2027-02-01", count: 9, cause: "predator", createdBy: ownerB.userId },
  ]);

  const ticketRows = await db
    .insert(tickets)
    .values([
      { farmId: farmA, raisedBy: owner.userId, createdBy: owner.userId, category: "equipment", title: "A", description: "a" },
      { farmId: farmB, raisedBy: ownerB.userId, createdBy: ownerB.userId, category: "supply", title: "B", description: "b" },
    ])
    .returning();
  ticketB = ticketRows[1].id;
});

afterAll(async () => {
  await close();
});

describe("farm users cannot read another farm's data", () => {
  it("farm directory only lists their own farm", async () => {
    const rows = await listFarms(db, owner);
    expect(rows.map((f) => f.id)).toEqual([farmA]);
  });

  it("opening another farm throws Forbidden", async () => {
    await expect(getFarm(db, owner, farmB)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getFarm(db, staff, farmB)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("seasons: asking for another farm throws, default scope is their own farm", async () => {
    await expect(listSeasons(db, owner, farmB)).rejects.toBeInstanceOf(ForbiddenError);
    const rows = await listSeasons(db, owner);
    expect(rows.every((s) => s.farmId === farmA)).toBe(true);
  });

  it("batches: never returns another farm's batches, even when filtered by its season", async () => {
    await expect(listBatches(db, owner, { farmId: farmB })).rejects.toBeInstanceOf(ForbiddenError);
    const [bSeason] = await db.select().from(seasons).where(eq(seasons.farmId, farmB));
    const rows = await listBatches(db, owner, { seasonId: bSeason.id });
    expect(rows).toEqual([]);
  });

  it("mortality: another farm's batch id returns nothing", async () => {
    const rows = await listMortality(db, owner, { batchId: batchB });
    expect(rows).toEqual([]);
    await expect(listMortality(db, owner, { batchId: batchB, farmId: farmB })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("tickets: another farm's ticket looks not found, and the network queue is not exposed", async () => {
    await expect(getTicket(db, owner, ticketB)).rejects.toBeInstanceOf(NotFoundError);
    await expect(listFarmTickets(db, owner, farmB)).rejects.toBeInstanceOf(ForbiddenError);
    const queue = await listTicketQueue(db, owner);
    expect(queue.every((t) => t.ticket.farmId === farmA)).toBe(true);
    expect(queue).toHaveLength(1);
  });
});

describe("farm_staff see the current season only", () => {
  it("lists only the active season", async () => {
    const rows = await listSeasons(db, staff);
    expect(rows.map((s) => s.status)).toEqual(["active"]);
  });

  it("lists only batches in the active season", async () => {
    const rows = await listBatches(db, staff);
    expect(rows.map((b) => b.code)).toEqual(["A-2027-01"]);
  });

  it("owners still see previous seasons", async () => {
    const rows = await listBatches(db, owner);
    expect(rows.map((b) => b.code).sort()).toEqual(["A-2026-01", "A-2027-01"]);
  });
});

describe("ZMMC staff", () => {
  it("see every farm in the directory", async () => {
    const rows = await listFarms(db, ops);
    expect(rows).toHaveLength(2);
  });

  it("must name a farm for farm-owned data", async () => {
    await expect(listSeasons(db, ops)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("opening a farm's data writes to audit_log", async () => {
    const before = await db.select().from(auditLog).where(eq(auditLog.actorId, ops.userId));
    const rows = await listMortality(db, ops, { farmId: farmB, batchId: batchB });
    expect(rows).toHaveLength(1);
    const after = await db.select().from(auditLog).where(eq(auditLog.actorId, ops.userId));
    expect(after.length).toBe(before.length + 1);
    expect(after.at(-1)).toMatchObject({ farmId: farmB, entity: "mortality_entry", action: "farm_data.view" });
  });

  it("can open any ticket, and the access is audited against its farm", async () => {
    const ticket = await getTicket(db, ops, ticketB);
    expect(ticket.farmId).toBe(farmB);
    const [last] = (await db.select().from(auditLog).where(eq(auditLog.entityId, ticketB))).slice(-1);
    expect(last).toMatchObject({ farmId: farmB, entity: "ticket" });
  });

  it("farm users' reads are not audited", async () => {
    const before = await db.select().from(auditLog);
    await listSeasons(db, owner);
    const after = await db.select().from(auditLog);
    expect(after.length).toBe(before.length);
  });
});

describe("database constraints", () => {
  it("rejects a farm user without a farm", async () => {
    await expect(db.insert(users).values({ email: "bad@example.com", role: "farm_staff" })).rejects.toThrow();
  });

  it("rejects a ZMMC user tied to a farm", async () => {
    await expect(db.insert(users).values({ email: "bad2@example.com", role: "zmmc_ops", farmId: farmA })).rejects.toThrow();
  });

  it("rejects a mortality correction without a reason", async () => {
    const [original] = await db.select().from(mortalityEntries).where(eq(mortalityEntries.farmId, farmA));
    await expect(
      db.insert(mortalityEntries).values({
        farmId: farmA,
        broodId: broodA,
        batchId: batchA,
        date: "2027-02-01",
        count: 2,
        cause: "heat",
        createdBy: owner.userId,
        supersedesId: original.id,
        correctedBy: owner.userId,
        correctedAt: new Date(),
      }),
    ).rejects.toThrow();
  });
});
