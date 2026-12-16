import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { broods, customers, farmCosts, farms, invoices, orders, packagingDays, seasons, slaughterBirds, slaughterDays, users } from "@/db/schema";
import { budgetPence, parsePerBird, parsePounds } from "@/lib/pnl";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  addCost,
  farmPnl,
  getCostStandards,
  getMortalityAlertBps,
  removeCost,
  setCostStandards,
  setMortalityAlertBps,
  updateCost,
} from ".";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let ops: Actor;
let admin: Actor;
let farmA: string;
let seasonId: string;
let closedSeason: string;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, b] = await db.insert(farms).values([{ name: "Alpha Farm" }, { name: "Bravo Farm" }]).returning();
  farmA = a.id;
  const rows = await db
    .insert(users)
    .values([
      { email: "o@a.example", name: "Olive", role: "farm_owner", farmId: a.id },
      { email: "s@a.example", role: "farm_staff", farmId: a.id },
      { email: "o@b.example", role: "farm_owner", farmId: b.id },
      { email: "ops@zmmc.example", role: "zmmc_ops" },
      { email: "admin@zmmc.example", role: "zmmc_admin" },
    ])
    .returning();
  owner = { userId: rows[0].id, role: "farm_owner", farmId: a.id };
  staff = { userId: rows[1].id, role: "farm_staff", farmId: a.id };
  ownerB = { userId: rows[2].id, role: "farm_owner", farmId: b.id };
  ops = { userId: rows[3].id, role: "zmmc_ops", farmId: null };
  admin = { userId: rows[4].id, role: "zmmc_admin", farmId: null };
  const by = owner.userId;
  const [s, old] = await db
    .insert(seasons)
    .values([
      { farmId: a.id, year: 2027, name: "2027", status: "active", createdBy: by },
      { farmId: a.id, year: 2026, name: "2026", status: "closed", createdBy: by },
    ])
    .returning();
  seasonId = s.id;
  closedSeason = old.id;
  // 660 chicks in March, 660 in April; 100 birds slaughtered in May (2 removed as mistakes).
  await db.insert(broods).values([
    { farmId: a.id, seasonId, code: "B1", breed: "hubbard_787", chicksDelivered: 660, arrivalDate: "2027-03-01", createdBy: by },
    { farmId: a.id, seasonId, code: "B2", breed: "hubbard_787", chicksDelivered: 660, arrivalDate: "2027-04-12", createdBy: by },
  ]);
  const [day] = await db.insert(slaughterDays).values({ farmId: a.id, seasonId, date: "2027-05-04", createdBy: by }).returning();
  await db.insert(slaughterBirds).values(
    Array.from({ length: 102 }, (_, i) => ({
      id: randomUUID(),
      farmId: a.id,
      slaughterDayId: day.id,
      slaughteredAt: new Date("2027-05-04T08:00:00Z"),
      isCurrent: i >= 2,
      correctedBy: i < 2 ? by : null,
      correctedAt: i < 2 ? new Date() : null,
      correctionReason: i < 2 ? "Entered twice" : null,
      createdBy: by,
    })),
  );
  // Revenue: £1,500 in May from this season; £999 from the old season (not counted).
  const [c] = await db.insert(customers).values({ farmId: a.id, name: "Shop", createdBy: by }).returning();
  let n = 1;
  for (const [sid, date, pence] of [[seasonId, "2027-05-05", 100_000], [seasonId, "2027-05-12", 50_000], [closedSeason, "2026-09-01", 99_900]] as const) {
    const [pd] = await db.insert(packagingDays).values({ farmId: a.id, seasonId: sid, date, createdBy: by }).returning();
    const [o] = await db.insert(orders).values({ farmId: a.id, packagingDayId: pd.id, customerId: c.id, status: "invoiced", createdBy: by }).returning();
    await db.insert(invoices).values({ farmId: a.id, orderId: o.id, number: `INV-${n++}`, invoiceDate: date, dueDate: date, totalPence: pence, createdBy: by });
  }
});

afterAll(async () => {
  await close();
});

describe("parsing", () => {
  it("pounds and pounds per bird", () => {
    expect(parsePounds("£1,234.50")).toBe(123_450);
    expect(parsePounds("0")).toEqual({ error: expect.stringMatching(/above zero/) });
    expect(parsePerBird("1.25")).toBe(12_500);
    expect(parsePerBird("0.015")).toBe(150);
    expect(parsePerBird("")).toBe(0);
    expect(parsePerBird("abc")).toEqual({ error: expect.any(String) });
    expect(budgetPence(12_500, 660)).toBe(82_500);
  });
});

describe("settings", () => {
  it("standard costs and the mortality alert: zmmc_admin only", async () => {
    await expect(setCostStandards(db, ops, { chicks: 100 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setCostStandards(db, owner, { chicks: 100 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setMortalityAlertBps(db, ops, 800)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setMortalityAlertBps(db, admin, 0)).rejects.toThrow(/percentage/);
    await setMortalityAlertBps(db, admin, 800);
    expect(await getMortalityAlertBps(db)).toBe(800);
    // £1.25 a chick, £3.00 feed a chick; £0.40 packaging and £0.10 delivery a bird slaughtered.
    await setCostStandards(db, admin, { chicks: 12_500, feed: 30_000, packaging: 4_000, delivery: 1_000 });
    const s = await getCostStandards(db);
    expect(s).toMatchObject({ chicks: 12_500, feed: 30_000, bedding: 0, packaging: 4_000, delivery: 1_000 });
  });
});

describe("costs", () => {
  it("owner and ZMMC enter costs; staff and other farms cannot", async () => {
    const cost = { seasonId, date: "2027-03-01", category: "chicks" as const, amountPence: 85_800, supplier: "Hatchery" };
    await expect(addCost(db, staff, cost)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addCost(db, ownerB, { ...cost, farmId: farmA })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addCost(db, owner, { ...cost, seasonId: closedSeason })).rejects.toThrow(/closed/);
    await expect(addCost(db, owner, { ...cost, amountPence: 0 })).rejects.toThrow(/amount/);
    await addCost(db, owner, cost);
    await addCost(db, owner, { ...cost, date: "2027-03-20", category: "feed", amountPence: 150_000, supplier: "Mill" });
    await addCost(db, ops, { ...cost, farmId: farmA, date: "2027-05-04", category: "packaging", amountPence: 5_000, supplier: null });
  });

  it("change and remove; a removed cost is kept but left out", async () => {
    const extra = await addCost(db, owner, { seasonId, date: "2027-04-01", category: "labour", amountPence: 1_000 });
    await updateCost(db, owner, extra.id, { date: "2027-04-02", category: "labour", amountPence: 2_000, description: "Help on the split" });
    await expect(removeCost(db, staff, extra.id)).rejects.toBeInstanceOf(ForbiddenError);
    await removeCost(db, owner, extra.id);
    const [row] = await db.select().from(farmCosts).where(eq(farmCosts.id, extra.id));
    expect(row).toMatchObject({ amountPence: 2000, removedBy: owner.userId });
    await expect(removeCost(db, owner, extra.id)).rejects.toThrow(/not found/);
  });
});

describe("P&L", () => {
  it("owner and ZMMC only", async () => {
    await expect(farmPnl(db, staff)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(farmPnl(db, ownerB, { farmId: farmA })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await farmPnl(db, ops, { farmId: farmA })).season?.id).toBe(seasonId);
  });

  it("by month: revenue, actual costs against budget, fees and profit", async () => {
    const p = await farmPnl(db, owner);
    expect(p.season?.name).toBe("2027");
    expect(p.months.map((m) => m.month)).toEqual(["2027-03", "2027-04", "2027-05"]);
    const [mar, apr, may] = p.months;
    // March: 660 chicks placed; budget chicks 660 x £1.25 = £825, feed 660 x £3 = £1,980.
    expect(mar).toMatchObject({ chicksPlaced: 660, revenuePence: 0 });
    expect(mar.costs.chicks).toEqual({ actual: 85_800, budget: 82_500 });
    expect(mar.costs.feed).toEqual({ actual: 150_000, budget: 198_000 });
    expect(mar.costsTotal).toEqual({ actual: 235_800, budget: 280_500 });
    expect(mar.profitPence).toBe(-235_800);
    // April: the removed labour cost is left out.
    expect(apr.costs.labour.actual).toBe(0);
    // May: 100 birds slaughtered (mistakes left out); revenue £1,500 from this season only.
    expect(may).toMatchObject({ birdsSlaughtered: 100, revenuePence: 150_000, invoices: 2 });
    expect(may.costs.packaging).toEqual({ actual: 5_000, budget: 4_000 });
    expect(may.costs.delivery).toEqual({ actual: 0, budget: 1_000 });
    // Fees before VAT: 6% and 1% of £1,500.
    expect(may.fees).toMatchObject({ msfPence: 9_000, levyPence: 1_500, totalPence: 10_500 });
    expect(may.profitPence).toBe(150_000 - 5_000 - 10_500);
    expect(p.total).toMatchObject({ revenuePence: 150_000, chicksPlaced: 1320, birdsSlaughtered: 100, costsTotal: { actual: 240_800 } });
    expect(p.total?.profitPence).toBe(150_000 - 240_800 - 10_500);
    expect(p.perBird).toEqual({ revenue: 1500, costs: 2408, profit: -1013 });
    expect(p.costs.map((c) => c.category)).toEqual(["chicks", "feed", "packaging"]);
  });

  it("an earlier season can be chosen", async () => {
    const p = await farmPnl(db, owner, { seasonId: closedSeason });
    expect(p.total?.revenuePence).toBe(99_900);
  });
});
