import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { farms, mortalityEntries, users } from "@/db/schema";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  ValidationError,
  correctMortality,
  createBrood,
  createSeason,
  getBrood,
  listCurrentMortality,
  recordMortality,
  splitBrood,
  updateBatch,
} from ".";

const TODAY = "2027-03-01";

let db: Db;
let close: () => Promise<void>;
let farmA: string;
let staff: Actor;
let owner: Actor;
let ownerB: Actor;
let broodId: string;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, b] = await db.insert(farms).values([{ name: "A" }, { name: "B" }]).returning({ id: farms.id });
  farmA = a.id;
  const [o, s, ob] = await db
    .insert(users)
    .values([
      { email: "owner@a.test", role: "farm_owner", farmId: a.id },
      { email: "staff@a.test", role: "farm_staff", farmId: a.id },
      { email: "owner@b.test", role: "farm_owner", farmId: b.id },
    ])
    .returning();
  owner = { userId: o.id, role: "farm_owner", farmId: a.id };
  staff = { userId: s.id, role: "farm_staff", farmId: a.id };
  ownerB = { userId: ob.id, role: "farm_owner", farmId: b.id };
  const season = await createSeason(db, owner, { year: 2027, name: "2027", makeCurrent: true });
  const brood = await createBrood(db, owner, {
    seasonId: season.id,
    breed: "hubbard_787",
    chicksDelivered: 660,
    arrivalDate: "2027-01-26",
    broodingDays: 14,
  });
  broodId = brood.id;
});

afterAll(async () => {
  await close();
});

describe("mortality while brooding", () => {
  it("records deaths on the brood", async () => {
    const e = await recordMortality(db, staff, {
      broodId,
      batchId: null,
      date: "2027-01-28",
      count: 7,
      cause: "unknown",
      today: TODAY,
    });
    expect(e.batchId).toBeNull();
    expect(e.createdBy).toBe(staff.userId);
    await recordMortality(db, staff, { broodId, batchId: null, date: "2027-01-30", count: 5, cause: "heat", today: TODAY });
  });

  it("refuses dates before arrival or in the future", async () => {
    const base = { broodId, batchId: null, count: 1, cause: "unknown" as const, today: TODAY };
    await expect(recordMortality(db, staff, { ...base, date: "2027-01-25" })).rejects.toBeInstanceOf(ValidationError);
    await expect(recordMortality(db, staff, { ...base, date: "2027-03-02" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses more deaths than birds alive", async () => {
    await expect(
      recordMortality(db, staff, { broodId, batchId: null, date: "2027-01-31", count: 649, cause: "unknown", today: TODAY }),
    ).rejects.toThrow(/648 birds alive/);
  });

  it("does not let another farm record deaths", async () => {
    await expect(
      recordMortality(db, ownerB, { broodId, batchId: null, date: "2027-01-31", count: 1, cause: "unknown", today: TODAY }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("mortality after the split", () => {
  let batch1: string;
  let batch2: string;

  beforeAll(async () => {
    const made = await splitBrood(db, owner, {
      broodId,
      splitDate: "2027-02-09",
      batches: [
        { chicksPlaced: 324, growOutWeeks: 9 },
        { chicksPlaced: 324, growOutWeeks: 10 },
      ],
    });
    [batch1, batch2] = made.map((b) => b.id);
  });

  it("no longer takes deaths on the brood", async () => {
    await expect(
      recordMortality(db, staff, { broodId, batchId: null, date: "2027-02-10", count: 1, cause: "unknown", today: TODAY }),
    ).rejects.toThrow(/Record deaths on its batches/);
  });

  it("records deaths on a batch from the split date", async () => {
    await expect(
      recordMortality(db, staff, { broodId, batchId: batch1, date: "2027-02-08", count: 1, cause: "predator", today: TODAY }),
    ).rejects.toThrow(/before the birds went out/);
    const e = await recordMortality(db, staff, {
      broodId,
      batchId: batch1,
      date: "2027-02-12",
      count: 3,
      cause: "predator",
      notes: "Fox",
      today: TODAY,
    });
    expect(e.batchId).toBe(batch1);
  });

  it("refuses a batch from another brood", async () => {
    await expect(
      recordMortality(db, staff, { broodId: "00000000-0000-0000-0000-000000000000", batchId: batch1, date: "2027-02-12", count: 1, cause: "other", today: TODAY }),
    ).rejects.toThrow(/not found/i);
  });

  it("totals brooding and batch deaths separately", async () => {
    const { brood } = await getBrood(db, owner, broodId);
    expect(brood.broodingDeaths).toBe(12);
    expect(brood.batches.map((b) => b.ownDeaths)).toEqual([3, 0]);
    expect(brood.batchDeaths).toBe(3);
  });

  it("refuses deaths once a batch is processed", async () => {
    await updateBatch(db, owner, { batchId: batch2, stage: "processed", growOutWeeks: 10 });
    await expect(
      recordMortality(db, staff, { broodId, batchId: batch2, date: "2027-02-12", count: 1, cause: "other", today: TODAY }),
    ).rejects.toThrow(/no longer on pasture/);
  });
});

describe("corrections", () => {
  it("keeps the original and adds a corrected version with who, when and why", async () => {
    const [original] = await listCurrentMortality(db, { farmId: farmA, broodId, batchId: null }).then((rows) =>
      rows.filter((r) => r.count === 5),
    );
    const corrected = await correctMortality(db, owner, {
      entryId: original.id,
      date: original.date,
      count: 4,
      cause: "heat",
      reason: "Miscounted",
      today: TODAY,
    });
    expect(corrected.supersedesId).toBe(original.id);
    expect(corrected.correctedBy).toBe(owner.userId);
    expect(corrected.correctionReason).toBe("Miscounted");
    expect(corrected.correctedAt).not.toBeNull();

    const [old] = await db.select().from(mortalityEntries).where(eq(mortalityEntries.id, original.id));
    expect(old.isCurrent).toBe(false);
    expect(old.count).toBe(5);

    const { brood } = await getBrood(db, owner, broodId);
    expect(brood.broodingDeaths).toBe(11);

    // The superseded row cannot be corrected again.
    await expect(
      correctMortality(db, owner, { entryId: original.id, date: original.date, count: 3, cause: "heat", reason: "x again", today: TODAY }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("needs a reason", async () => {
    const [row] = await listCurrentMortality(db, { farmId: farmA, broodId, batchId: null });
    await expect(
      correctMortality(db, owner, { entryId: row.id, date: row.date, count: 1, cause: "heat", reason: " ", today: TODAY }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("still allows correcting brooding deaths after the split, within the brooding dates", async () => {
    const [row] = await listCurrentMortality(db, { farmId: farmA, broodId, batchId: null });
    await expect(
      correctMortality(db, owner, { entryId: row.id, date: "2027-02-10", count: row.count, cause: row.cause, reason: "Date", today: TODAY }),
    ).rejects.toThrow(/after brooding ended/);
    const ok = await correctMortality(db, owner, {
      entryId: row.id,
      date: "2027-01-29",
      count: row.count,
      cause: row.cause,
      reason: "Wrong day",
      today: TODAY,
    });
    expect(ok.date).toBe("2027-01-29");
  });

  it("does not let another farm correct an entry", async () => {
    const [row] = await listCurrentMortality(db, { farmId: farmA, broodId });
    await expect(
      correctMortality(db, ownerB, { entryId: row.id, date: row.date, count: 0, cause: "other", reason: "Nope", today: TODAY }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
