import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { auditLog, customers, farms, invoices, orders, packagingDays, seasons, users } from "@/db/schema";
import { addMonths, bpsOf, feesOn, parsePercent, ratesFor } from "@/lib/fees";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import { ForbiddenError, farmFeeStatement, feeRateHistory, networkFees, setFeeRates } from ".";
import { eq } from "drizzle-orm";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let ops: Actor;
let admin: Actor;
let farmA: string;
let farmB: string;
const today = "2027-03-15";

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, b, gone] = await db
    .insert(farms)
    .values([{ name: "Alpha Farm" }, { name: "Bravo Farm", feeModel: "set_fee" }, { name: "Old Farm", status: "archived" }])
    .returning();
  farmA = a.id;
  farmB = b.id;
  void gone;
  const rows = await db
    .insert(users)
    .values([
      { email: "o@a.example", role: "farm_owner", farmId: a.id },
      { email: "s@a.example", role: "farm_staff", farmId: a.id },
      { email: "o@b.example", role: "farm_owner", farmId: b.id },
      { email: "ops@zmmc.example", role: "zmmc_ops" },
      { email: "admin@zmmc.example", name: "Ada", role: "zmmc_admin" },
    ])
    .returning();
  owner = { userId: rows[0].id, role: "farm_owner", farmId: a.id };
  staff = { userId: rows[1].id, role: "farm_staff", farmId: a.id };
  ownerB = { userId: rows[2].id, role: "farm_owner", farmId: b.id };
  ops = { userId: rows[3].id, role: "zmmc_ops", farmId: null };
  admin = { userId: rows[4].id, role: "zmmc_admin", farmId: null };

  // Invoices: Alpha in Feb (two) and Mar 2027 and Dec 2026; Bravo in Mar.
  let n = 1;
  async function invoice(farmId: string, by: string, date: string, totalPence: number, status: "invoiced" | "packed" = "invoiced") {
    const [season] = await db.select().from(seasons).where(eq(seasons.farmId, farmId));
    const s = season ?? (await db.insert(seasons).values({ farmId, year: 2027, name: "2027", createdBy: by }).returning())[0];
    const [c] = await db.insert(customers).values({ farmId, name: `Shop ${n}`, createdBy: by }).returning();
    const [day] = await db.insert(packagingDays).values({ farmId, seasonId: s.id, date, createdBy: by }).onConflictDoNothing().returning();
    const dayId = day?.id ?? (await db.select().from(packagingDays).where(eq(packagingDays.date, date)))[0].id;
    const [o] = await db.insert(orders).values({ farmId, packagingDayId: dayId, customerId: c.id, status, createdBy: by }).returning();
    if (status === "invoiced") await db.insert(invoices).values({ farmId, orderId: o.id, number: `INV-${n}`, invoiceDate: date, dueDate: date, totalPence, createdBy: by });
    n++;
  }
  await invoice(farmA, owner.userId, "2026-12-08", 50_000);
  await invoice(farmA, owner.userId, "2027-02-02", 123_456);
  await invoice(farmA, owner.userId, "2027-02-09", 100_000);
  await invoice(farmA, owner.userId, "2027-03-09", 80_000);
  await invoice(farmA, owner.userId, "2027-03-09", 0, "packed");
  await invoice(farmB, ownerB.userId, "2027-03-02", 200_000);
});

afterAll(async () => {
  await close();
});

describe("fee calculation", () => {
  it("6% and 1% of revenue, rounded to the penny", () => {
    expect(bpsOf(123_456, 600)).toBe(7407);
    expect(feesOn(223_456, { feeModel: "msf", msfRateBps: 600, marketingLevyBps: 100 })).toEqual({ revenuePence: 223_456, msfPence: 13_407, levyPence: 2235, totalPence: 15_642 });
    expect(feesOn(100_000, { feeModel: "set_fee", msfRateBps: 600, marketingLevyBps: 100 })).toEqual({ revenuePence: 100_000, msfPence: 0, levyPence: 0, totalPence: 0 });
  });
});

describe("rates over time", () => {
  const start = { feeModel: "msf" as const, msfRateBps: 600, marketingLevyBps: 100 };
  it("a month uses the latest change on or before it", () => {
    const changes = [
      { effectiveFrom: "2027-06-01", feeModel: "set_fee" as const, msfRateBps: 0, marketingLevyBps: 0 },
      { effectiveFrom: "2027-03-01", feeModel: "msf" as const, msfRateBps: 500, marketingLevyBps: 200 },
    ];
    expect(ratesFor("2027-02", start, changes)).toEqual(start);
    expect(ratesFor("2027-03", start, changes).msfRateBps).toBe(500);
    expect(ratesFor("2027-05", start, changes).marketingLevyBps).toBe(200);
    expect(ratesFor("2027-06", start, changes).feeModel).toBe("set_fee");
  });
  it("reads percentages and moves months", () => {
    expect(parsePercent("6")).toBe(600);
    expect(parsePercent("1.25%")).toBe(125);
    expect(parsePercent("6.125")).toHaveProperty("error");
    expect(parsePercent("101")).toHaveProperty("error");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
  });
});

describe("farm fee statement", () => {
  it("each month of the year to date, from invoices", async () => {
    const s = await farmFeeStatement(db, owner, { today });
    expect(s.months.map((m) => m.month)).toEqual(["2027-02", "2027-03"]);
    expect(s.months[0]).toMatchObject({ invoices: 2, revenuePence: 223_456, msfPence: 13_407, levyPence: 2235 });
    expect(s.total).toMatchObject({ invoices: 3, revenuePence: 303_456, msfPence: 13_407 + 4800, levyPence: 2235 + 800 });
    expect(s.notInvoiced).toEqual({ orders: 1, since: "2027-03-09" });
    expect(s.years).toEqual([2027, 2026]);
  });

  it("a past year runs to December, and a month lists its invoices", async () => {
    const s = await farmFeeStatement(db, owner, { year: 2026, month: "2026-12", today });
    expect(s.months.map((m) => m.month)).toEqual(["2026-12"]);
    expect(s.total.revenuePence).toBe(50_000);
    expect(s.monthInvoices?.map((i) => i.number)).toEqual(["INV-1"]);
    await expect(farmFeeStatement(db, owner, { year: 2026, month: "2027-01", today })).rejects.toThrow(/month/);
  });

  it("owners and ZMMC only; ZMMC reads are audited", async () => {
    await expect(farmFeeStatement(db, staff, { today })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(farmFeeStatement(db, ownerB, { farmId: farmA, today })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await farmFeeStatement(db, ops, { farmId: farmB, today })).total.msfPence).toBe(0);
    const audits = await db.select().from(auditLog).where(eq(auditLog.actorId, ops.userId));
    expect(audits.some((r) => r.farmId === farmB && r.entity === "fee_statement")).toBe(true);
  });
});

describe("network fees", () => {
  it("this month, last month and year to date per farm, archived farms left out", async () => {
    await expect(networkFees(db, owner, { today })).rejects.toBeInstanceOf(ForbiddenError);
    const n = await networkFees(db, ops, { today });
    expect(n.rows.map((r) => r.farmName)).toEqual(["Alpha Farm", "Bravo Farm"]);
    const [a, b] = n.rows;
    expect(a.thisMonth.revenuePence).toBe(80_000);
    expect(a.lastMonth).toMatchObject({ revenuePence: 223_456, totalPence: 15_642 });
    expect(a.yearToDate).toMatchObject({ revenuePence: 303_456, totalPence: 15_642 + 5600 });
    expect(a.notInvoiced).toBe(1);
    expect(b.thisMonth).toMatchObject({ revenuePence: 200_000, totalPence: 0 });
    expect(n.totals.thisMonth.revenuePence).toBe(280_000);
  });

  it("in January, last month is December of the year before", async () => {
    const n = await networkFees(db, ops, { today: "2027-01-10" });
    expect(n.lastMonth).toBe("2026-12");
    expect(n.rows[0].lastMonth.revenuePence).toBe(50_000);
    expect(n.rows[0].yearToDate.revenuePence).toBe(0);
  });
});

describe("changing fee rates", () => {
  it("zmmc_admin only", async () => {
    const input = { farmId: farmA, from: "2027-03", feeModel: "msf" as const, msfRateBps: 500, marketingLevyBps: 200, today };
    await expect(setFeeRates(db, ops, input)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setFeeRates(db, owner, input)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setFeeRates(db, admin, { ...input, from: "2027-13" })).rejects.toThrow(/month/);
    await expect(setFeeRates(db, admin, { ...input, msfRateBps: 10_001 })).rejects.toThrow(/0 to 100/);
  });

  it("from March, MSF 5% and levy 2%: February keeps 6% and 1%, kept separate", async () => {
    await setFeeRates(db, admin, { farmId: farmA, from: "2027-03", feeModel: "msf", msfRateBps: 450, marketingLevyBps: 200, today });
    // A second change for the same month replaces the first.
    await setFeeRates(db, admin, { farmId: farmA, from: "2027-03", feeModel: "msf", msfRateBps: 500, marketingLevyBps: 200, note: "Agreed", today });
    const s = await farmFeeStatement(db, owner, { today });
    const [feb, mar] = s.months;
    expect(feb).toMatchObject({ msfPence: 13_407, levyPence: 2235, rates: { msfRateBps: 600, marketingLevyBps: 100 } });
    expect(mar).toMatchObject({ revenuePence: 80_000, msfPence: 4000, levyPence: 1600, totalPence: 5600, rates: { msfRateBps: 500 } });
    expect(s.current).toMatchObject({ msfRateBps: 500, marketingLevyBps: 200 });
    const h = await feeRateHistory(db, ops, farmA);
    expect(h.starting.msfRateBps).toBe(600);
    expect(h.changes).toMatchObject([{ effectiveFrom: "2027-03-01", msfRateBps: 500, note: "Agreed", createdBy: "Ada" }]);
    const n = await networkFees(db, ops, { today });
    expect(n.rows[0]).toMatchObject({ current: { msfRateBps: 500 }, lastMonth: { msfPence: 13_407 }, thisMonth: { msfPence: 4000, levyPence: 1600 } });
  });

  it("a farm moved to a set fee pays nothing from that month", async () => {
    await setFeeRates(db, admin, { farmId: farmA, from: "2027-03", feeModel: "set_fee", msfRateBps: 0, marketingLevyBps: 0, today });
    const s = await farmFeeStatement(db, owner, { today });
    expect(s.months[1]).toMatchObject({ totalPence: 0, rates: { feeModel: "set_fee" } });
    expect(s.months[0].totalPence).toBe(15_642);
  });
});
