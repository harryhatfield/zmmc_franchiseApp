import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { auditLog, farms, seasons, users } from "@/db/schema";
import { addDays, mondayOf, todayInLondon } from "@/lib/dates";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  createBrood,
  createCustomer,
  createSeason,
  createStandingOrder,
  listProducts,
  networkDashboard,
  recordMortality,
  splitBrood,
} from ".";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let ops: Actor;
let admin: Actor;
let farmA: string;
const today = todayInLondon();
const thisMonday = mondayOf(today);
const arrival = addDays(thisMonday, -63); // first delivery 9 weeks ago: first slaughter this week

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, b] = await db.insert(farms).values([{ name: "Alpha Farm", status: "active" }, { name: "Bravo Farm" }]).returning();
  farmA = a.id;
  void b;
  const rows = await db
    .insert(users)
    .values([
      { email: "owner@a.example", name: "Olive", role: "farm_owner", farmId: a.id },
      { email: "ops@zmmc.example", role: "zmmc_ops" },
      { email: "admin@zmmc.example", role: "zmmc_admin" },
    ])
    .returning();
  owner = { userId: rows[0].id, role: "farm_owner", farmId: a.id };
  ops = { userId: rows[1].id, role: "zmmc_ops", farmId: null };
  admin = { userId: rows[2].id, role: "zmmc_admin", farmId: null };

  const season = await createSeason(db, owner, { year: Number(arrival.slice(0, 4)), name: "Season", makeCurrent: true });
  await db
    .update(seasons)
    .set({ planTargetBirds: 10_000, planMortalityBps: 700, planChicksPerDelivery: 660, planFirstDelivery: arrival, planGrowOutWeeks: [9, 10] })
    .where(eq(seasons.id, season.id));
  const brood = await createBrood(db, owner, { seasonId: season.id, breed: "hubbard_787", chicksDelivered: 660, arrivalDate: arrival, broodingDays: 14 });
  await recordMortality(db, owner, { broodId: brood.id, batchId: null, date: addDays(arrival, 3), count: 10, cause: "heat", today });
  const [first] = await splitBrood(db, owner, {
    broodId: brood.id,
    splitDate: addDays(arrival, 14),
    batches: [
      { chicksPlaced: 325, growOutWeeks: 9 },
      { chicksPlaced: 325, growOutWeeks: 10 },
    ],
  });
  await recordMortality(db, owner, { broodId: brood.id, batchId: first.id, date: addDays(arrival, 16), count: 5, cause: "predator", today });

  const [packed] = (await listProducts(db, owner)).map((p) => p.id);
  const customer = await createCustomer(db, owner, { name: "Smith's Butchers" });
  await createStandingOrder(db, owner, { customerId: customer.id, frequency: "weekly", startDate: thisMonday, items: [{ productId: packed, requestedBirds: 100 }] });
});

afterAll(async () => {
  await close();
});

describe("ZMMC network dashboard", () => {
  it("is for ZMMC only", async () => {
    await expect(networkDashboard(db, owner)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(networkDashboard(db, ops)).resolves.toBeTruthy();
  });

  it("planned slaughters: expected from batches, then the plan, less birds on order", async () => {
    const { weeks } = await networkDashboard(db, admin, { weeks: 3, today });
    expect(weeks.map((w) => w.monday)).toEqual([thisMonday, addDays(thisMonday, 7), addDays(thisMonday, 14)]);
    const [w0, w1, w2] = weeks.map((w) => w.farms[0]);
    expect(w0).toMatchObject({ farmName: "Alpha Farm", source: "batches", expected: 320, ordered: 100, packed: 100, customers: 1, toSell: 220 });
    expect(w1).toMatchObject({ source: "batches", expected: 325, toSell: 225 });
    // Second delivery not yet arrived: the plan's birds per batch (330 chicks at 7%).
    expect(w2).toMatchObject({ source: "plan", expected: 306, toSell: 206 });
    expect(weeks[0].farms).toHaveLength(1); // Bravo has no season
    expect(weeks[0]).toMatchObject({ expected: 320, ordered: 100, toSell: 220, over: 0 });
  });

  it("mortality by farm, season to date", async () => {
    const { mortality, totals } = await networkDashboard(db, admin, { today });
    const alpha = mortality.find((m) => m.farmId === farmA)!;
    expect(alpha).toMatchObject({ chicks: 660, deaths: 15, bps: 227, overThreshold: false, alive: 645, batchesOnPasture: 2, deathsLast7Days: 0 });
    expect(mortality.find((m) => m.farmName === "Bravo Farm")).toMatchObject({ seasonName: null, chicks: 0 });
    expect(totals).toMatchObject({ farms: 2, activeFarms: 1, chicks: 660, deaths: 15, alive: 645 });
  });

  it("each farm read by ZMMC is audited", async () => {
    const rows = await db.select().from(auditLog).where(eq(auditLog.actorId, admin.userId));
    expect(rows.some((r) => r.farmId === farmA)).toBe(true);
  });
});
