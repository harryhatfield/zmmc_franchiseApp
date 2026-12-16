import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { auditLog, broods, farms, mortalityEntries, users } from "@/db/schema";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  ValidationError,
  createBrood,
  createSeason,
  getBatch,
  getBrood,
  seasonPlanInput,
  listBroods,
  setSeasonStatus,
  splitBrood,
  updateBatch,
  updateBrood,
  updateSeasonPlan,
  updateFarmSettings,
} from ".";

let db: Db;
let close: () => Promise<void>;
let farmA: string;
let farmB: string;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let ops: Actor;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  [{ id: farmA }, { id: farmB }] = await db
    .insert(farms)
    .values([{ name: "Berkshire Broilers" }, { name: "Hampton Estate" }])
    .returning({ id: farms.id });
  const [o, s, ob, op] = await db
    .insert(users)
    .values([
      { email: "owner@a.test", role: "farm_owner", farmId: farmA },
      { email: "staff@a.test", role: "farm_staff", farmId: farmA },
      { email: "owner@b.test", role: "farm_owner", farmId: farmB },
      { email: "ops@zmmc.test", role: "zmmc_ops" },
    ])
    .returning();
  owner = { userId: o.id, role: "farm_owner", farmId: farmA };
  staff = { userId: s.id, role: "farm_staff", farmId: farmA };
  ownerB = { userId: ob.id, role: "farm_owner", farmId: farmB };
  ops = { userId: op.id, role: "zmmc_ops", farmId: null };
});

afterAll(async () => {
  await close();
});

const brood660 = (seasonId: string) => ({
  seasonId,
  breed: "hubbard_787" as const,
  chicksDelivered: 660,
  arrivalDate: "2027-01-26",
  broodingDays: 14,
});

describe("seasons", () => {
  it("lets the owner create a current season, but only one at a time", async () => {
    const season = await createSeason(db, owner, { year: 2027, name: "2027", makeCurrent: true });
    expect(season.status).toBe("active");
    expect(season.farmId).toBe(farmA);
    await expect(createSeason(db, owner, { year: 2028, name: "2028", makeCurrent: true })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("rejects a duplicate season name for the same year", async () => {
    await expect(createSeason(db, owner, { year: 2027, name: "2027" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("does not let staff create seasons", async () => {
    await expect(createSeason(db, staff, { year: 2029, name: "2029" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("does not let an owner create a season on another farm", async () => {
    await expect(createSeason(db, ownerB, { farmId: farmA, year: 2030, name: "2030" })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("lets ZMMC ops create a season for a farm, and audits it", async () => {
    const season = await createSeason(db, ops, { farmId: farmB, year: 2027, name: "2027", makeCurrent: true });
    expect(season.farmId).toBe(farmB);
    const rows = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.actorId, ops.userId), eq(auditLog.action, "farm_data.create")));
    expect(rows.some((r) => r.farmId === farmB && r.entity === "season")).toBe(true);
  });

  it("never reopens a closed season", async () => {
    const season = await createSeason(db, owner, { year: 2026, name: "2026" });
    await setSeasonStatus(db, owner, { seasonId: season.id, status: "closed" });
    await expect(setSeasonStatus(db, owner, { seasonId: season.id, status: "active" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(createBrood(db, owner, brood660(season.id))).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("broods and batches", () => {
  let seasonA: string;
  let seasonB: string;
  let broodId: string;

  beforeAll(async () => {
    const [a] = await listSeasonsFor(owner);
    const [b] = await listSeasonsFor(ownerB);
    seasonA = a;
    seasonB = b;
  });

  async function listSeasonsFor(actor: Actor) {
    const { listSeasons } = await import(".");
    const rows = await listSeasons(db, actor);
    return rows.filter((r) => r.status === "active").map((r) => r.id);
  }

  it("numbers broods within the season year", async () => {
    const first = await createBrood(db, owner, brood660(seasonA));
    const second = await createBrood(db, staff, { ...brood660(seasonA), arrivalDate: "2027-02-09" });
    expect(first.code).toBe("2027-01");
    expect(second.code).toBe("2027-02");
    expect(first.status).toBe("brooding");
    broodId = first.id;
  });

  it("does not let a farm user add a brood to another farm's season", async () => {
    await expect(createBrood(db, ownerB, brood660(seasonA))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("does not let a farm user open another farm's brood", async () => {
    await expect(getBrood(db, ownerB, broodId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(splitBrood(db, ownerB, { broodId, splitDate: "2027-02-09", batches: [{ chicksPlaced: 1, growOutWeeks: 9 }] })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("rejects silly numbers", async () => {
    await expect(createBrood(db, owner, { ...brood660(seasonA), chicksDelivered: 0 })).rejects.toBeInstanceOf(ValidationError);
    await expect(createBrood(db, owner, { ...brood660(seasonA), broodingDays: 0 })).rejects.toBeInstanceOf(ValidationError);
    await expect(createBrood(db, owner, { ...brood660(seasonA), arrivalDate: "2027-02-30" })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("will not split more birds than are alive after brooding deaths", async () => {
    await db.insert(mortalityEntries).values({
      farmId: farmA,
      broodId,
      date: "2027-01-28",
      count: 12,
      cause: "unknown",
      createdBy: staff.userId,
    });
    const err = await splitBrood(db, owner, {
      broodId,
      splitDate: "2027-02-09",
      batches: [{ chicksPlaced: 330, growOutWeeks: 9 }, { chicksPlaced: 330, growOutWeeks: 10 }],
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as Error).message).toContain("only 648 are alive");
  });

  it("rejects a split before arrival", async () => {
    await expect(
      splitBrood(db, owner, { broodId, splitDate: "2027-01-20", batches: [{ chicksPlaced: 300, growOutWeeks: 9 }] }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a slaughter age outside 9 to 12 weeks", async () => {
    await expect(
      splitBrood(db, owner, { broodId, splitDate: "2027-02-09", batches: [{ chicksPlaced: 300, growOutWeeks: 8 }] }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("splits a brood once, numbering batches in slaughter order", async () => {
    const made = await splitBrood(db, staff, {
      broodId,
      splitDate: "2027-02-09",
      // Given oldest first: still numbered youngest first.
      batches: [
        { chicksPlaced: 320, growOutWeeks: 10 },
        { chicksPlaced: 324, growOutWeeks: 9 },
      ],
    });
    expect(made.map((b) => b.code)).toEqual(["0127", "0227"]);
    expect(made.map((b) => b.growOutWeeks)).toEqual([9, 10]);
    expect(made.map((b) => b.chicksPlaced)).toEqual([324, 320]);
    expect(made.map((b) => b.stage)).toEqual(["pasture", "pasture"]);
    // Arrived 26/01/2027: 9 weeks is the week of 29/03, 10 weeks the week of 05/04.
    expect(made.map((b) => b.targetSlaughterWeek)).toEqual(["2027-03-29", "2027-04-05"]);

    const [stored] = await db.select().from(broods).where(eq(broods.id, broodId));
    expect(stored.status).toBe("split");
    expect(stored.splitDate).toBe("2027-02-09");

    await expect(
      splitBrood(db, owner, { broodId, splitDate: "2027-02-09", batches: [{ chicksPlaced: 1, growOutWeeks: 9 }] }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(updateBrood(db, owner, { broodId, ...brood660(seasonA) })).rejects.toBeInstanceOf(ValidationError);
  });

  it("lets only one of two simultaneous splits through", async () => {
    const brood = await createBrood(db, owner, { ...brood660(seasonA), arrivalDate: "2027-02-23" });
    const attempt = () =>
      splitBrood(db, owner, { broodId: brood.id, splitDate: "2027-03-09", batches: [{ chicksPlaced: 330, growOutWeeks: 9 }, { chicksPlaced: 330, growOutWeeks: 10 }] });
    const results = await Promise.allSettled([attempt(), attempt()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const { brood: stored } = await getBrood(db, owner, brood.id);
    // The season's numbering carries on from the first brood.
    expect(stored.batches.map((b) => b.code)).toEqual(["0327", "0427"]);
  });

  it("lists broods with their batches and brooding deaths", async () => {
    const list = await listBroods(db, owner, { seasonId: seasonA });
    const first = list.find((b) => b.id === broodId);
    expect(first?.batches).toHaveLength(2);
    expect(first?.broodingDeaths).toBe(12);
    expect(first?.batchDeaths).toBe(0);
  });

  it("does not list another farm's broods", async () => {
    const list = await listBroods(db, ownerB, { seasonId: seasonA });
    expect(list).toEqual([]);
    const own = await listBroods(db, ownerB, { seasonId: seasonB });
    expect(own).toEqual([]);
  });

  it("updates a batch's stage and slaughter week, only on the owning farm", async () => {
    const { brood } = await getBrood(db, owner, broodId);
    const batchId = brood.batches[0].id;
    await expect(
      updateBatch(db, ownerB, { batchId, stage: "processed", growOutWeeks: 9 }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const updated = await updateBatch(db, staff, { batchId, stage: "processed", growOutWeeks: 11 });
    expect(updated.stage).toBe("processed");
    expect(updated.growOutWeeks).toBe(11);
    expect(updated.targetSlaughterWeek).toBe("2027-04-12");
    await expect(updateBatch(db, staff, { batchId, stage: "pasture", growOutWeeks: 13 })).rejects.toBeInstanceOf(
      ValidationError,
    );

    const detail = await getBatch(db, owner, batchId);
    expect(detail.slaughterWeekday).toBe(2);
    expect(detail.brood.id).toBe(broodId);
  });
});

describe("farm settings", () => {
  it("lets the owner set the slaughter day", async () => {
    const farm = await updateFarmSettings(db, owner, { slaughterWeekday: 4 });
    expect(farm.slaughterWeekday).toBe(4);
  });

  it("does not let staff or another farm's owner change it", async () => {
    await expect(updateFarmSettings(db, staff, { slaughterWeekday: 3 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateFarmSettings(db, ownerB, { farmId: farmA, slaughterWeekday: 3 })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("rejects a day that is not 1 to 7", async () => {
    await expect(updateFarmSettings(db, owner, { slaughterWeekday: 8 })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("season plan", () => {
  const plan = {
    targetBirds: 10_000,
    mortalityBps: 600,
    chicksPerDelivery: 660,
    firstDelivery: "2030-01-28",
    growOutWeeks: [9, 10] as [number, number],
    finishBy: "2030-11-08",
  };

  it("shows defaults until saved, then the saved plan", async () => {
    const season = await createSeason(db, owner, { year: 2030, name: "2030 plan" });
    const before = seasonPlanInput(season);
    expect(before).toMatchObject({ saved: false, targetBirds: 10_000, mortalityBps: 700, firstDelivery: "2030-01-21" });
    expect(seasonPlanInput(season, "2030-02-04").firstDelivery).toBe("2030-02-04");

    const saved = await updateSeasonPlan(db, owner, { seasonId: season.id, ...plan });
    expect(seasonPlanInput(saved)).toMatchObject({ saved: true, ...plan });
  });

  it("staff cannot change it, bad values are refused, closed seasons are read-only", async () => {
    const season = await createSeason(db, owner, { year: 2031, name: "2031 plan" });
    await expect(updateSeasonPlan(db, staff, { seasonId: season.id, ...plan })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateSeasonPlan(db, ownerB, { seasonId: season.id, ...plan })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateSeasonPlan(db, owner, { seasonId: season.id, ...plan, mortalityBps: 9000 })).rejects.toThrow(/Mortality aim/);
    await setSeasonStatus(db, owner, { seasonId: season.id, status: "closed" });
    await expect(updateSeasonPlan(db, owner, { seasonId: season.id, ...plan })).rejects.toThrow(/closed/);
  });

  it("ZMMC can set a farm's plan, and it is audited", async () => {
    const season = await createSeason(db, owner, { year: 2032, name: "2032 plan" });
    await updateSeasonPlan(db, ops, { seasonId: season.id, ...plan });
    const rows = await db.select().from(auditLog).where(and(eq(auditLog.entityId, season.id), eq(auditLog.action, "farm_data.update")));
    expect(rows).toHaveLength(1);
  });
});
