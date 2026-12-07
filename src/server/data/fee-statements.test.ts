import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { customers, farms, feeStatements, invoices, orders, packagingDays, seasons, users } from "@/db/schema";
import { statementDates, statementNumber, statementStatus, withVat } from "@/lib/fees";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  allFeeStatements,
  claimStatementsToEmail,
  getZmmcDetails,
  missingZmmcDetails,
  releaseStatementEmail,
  saveZmmcDetails,
  getFeeStatement,
  listFeeStatements,
  networkFees,
  recordFeePayment,
  replaceFeeStatement,
  setFeeRates,
} from ".";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let ops: Actor;
let admin: Actor;
let farmA: string;
let farmB: string;
let n = 1;

async function invoice(farmId: string, by: string, date: string, totalPence: number) {
  const [season] = await db.select().from(seasons).where(eq(seasons.farmId, farmId));
  const s = season ?? (await db.insert(seasons).values({ farmId, year: 2027, name: "2027", createdBy: by }).returning())[0];
  const [c] = await db.insert(customers).values({ farmId, name: `Shop ${n}`, createdBy: by }).returning();
  const [day] = await db.insert(packagingDays).values({ farmId, seasonId: s.id, date, createdBy: by }).onConflictDoNothing().returning();
  const dayId = day?.id ?? (await db.select().from(packagingDays).where(and(eq(packagingDays.farmId, farmId), eq(packagingDays.date, date))))[0].id;
  const [o] = await db.insert(orders).values({ farmId, packagingDayId: dayId, customerId: c.id, status: "invoiced", createdBy: by }).returning();
  await db.insert(invoices).values({ farmId, orderId: o.id, number: `INV-${n}`, invoiceDate: date, dueDate: date, totalPence, createdBy: by });
  n++;
}

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, b] = await db
    .insert(farms)
    .values([
      { name: "Alpha Farm", addressLine1: "Home Farm", town: "Newbury", postcode: "RG14 1AA" },
      { name: "Bravo Farm", feeModel: "set_fee" },
    ])
    .returning();
  farmA = a.id;
  farmB = b.id;
  const rows = await db
    .insert(users)
    .values([
      { email: "o@a.example", role: "farm_owner", farmId: a.id },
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
  await invoice(farmA, owner.userId, "2027-01-31", 100_000);
  await invoice(farmA, owner.userId, "2027-02-02", 123_456);
  await invoice(farmA, owner.userId, "2027-02-27", 100_000);
  await invoice(farmA, owner.userId, "2027-03-09", 80_000);
  await invoice(farmB, ownerB.userId, "2027-02-02", 200_000);
});

afterAll(async () => {
  await close();
});

describe("statement dates", () => {
  it("dated the 1st of the next month, due 30 days later", () => {
    expect(statementDates("2027-02", "2027-03-01")).toEqual({ statementDate: "2027-03-01", dueDate: "2027-03-31" });
    expect(statementDates("2027-02", "2027-03-07")).toEqual({ statementDate: "2027-03-01", dueDate: "2027-03-31" });
    expect(statementDates("2026-12", "2027-01-02")).toEqual({ statementDate: "2027-01-01", dueDate: "2027-01-31" });
  });
  it("made more than a week late, it is dated the day it was made so the farm still gets 30 days", () => {
    expect(statementDates("2027-01", "2027-03-15")).toEqual({ statementDate: "2027-03-15", dueDate: "2027-04-14" });
  });
  it("numbers and status", () => {
    expect(statementNumber(7)).toBe("FS00007");
    expect(statementStatus({ paidOn: null, dueDate: "2027-03-31" }, "2027-03-31")).toBe("due");
    expect(statementStatus({ paidOn: null, dueDate: "2027-03-31" }, "2027-04-01")).toBe("overdue");
    expect(statementStatus({ paidOn: "2027-04-02", dueDate: "2027-03-31" }, "2027-05-01")).toBe("paid");
  });
});

describe("making statements", () => {
  it("nothing for a month still running", async () => {
    const s = await listFeeStatements(db, owner, { today: "2027-01-20" });
    expect(s.statements).toEqual([]);
  });

  it("once January ends, January's statement: MSF and levy separate, 30 day terms", async () => {
    const s = await listFeeStatements(db, owner, { today: "2027-02-03" });
    expect(s.statements).toHaveLength(1);
    expect(s.statements[0]).toMatchObject({
      month: "2027-01",
      revenuePence: 100_000,
      invoiceCount: 1,
      msfRateBps: 600,
      msfPence: 6000,
      marketingLevyBps: 100,
      levyPence: 1000,
      vatRateBps: 2000,
      vatPence: 1400,
      totalPence: 8400,
      statementDate: "2027-02-01",
      dueDate: "2027-03-03",
      status: "due",
      revenueNow: null,
    });
    expect(s).toMatchObject({ outstandingPence: 8400, overduePence: 0, nextDue: "2027-03-03" });
  });

  it("looking again makes no second statement; February's comes when February ends", async () => {
    await listFeeStatements(db, owner, { today: "2027-02-20" });
    const s = await listFeeStatements(db, owner, { today: "2027-03-02" });
    expect(s.statements.map((x) => x.month)).toEqual(["2027-02", "2027-01"]);
    expect(s.statements[0]).toMatchObject({ revenuePence: 223_456, invoiceCount: 2, msfPence: 13_407, levyPence: 2235, vatPence: 3128, totalPence: 18_770, dueDate: "2027-03-31" });
    expect(s.statements[1].number).toBeLessThan(s.statements[0].number);
    const all = await db.select().from(feeStatements).where(eq(feeStatements.farmId, farmA));
    expect(all).toHaveLength(2);
  });

  it("a farm on a set fee gets no statement", async () => {
    const s = await listFeeStatements(db, ownerB, { today: "2027-03-02" });
    expect(s.statements).toEqual([]);
  });

  it("frozen figures: a later rate change does not alter a statement already made", async () => {
    await setFeeRates(db, admin, { farmId: farmA, from: "2027-02", feeModel: "msf", msfRateBps: 500, marketingLevyBps: 200, today: "2027-03-02" });
    const s = await listFeeStatements(db, owner, { today: "2027-03-02" });
    expect(s.statements[0]).toMatchObject({ month: "2027-02", msfRateBps: 600, msfPence: 13_407 });
  });
});

describe("who can see and change statements", () => {
  it("farm staff and other farms cannot see them", async () => {
    await expect(listFeeStatements(db, staff, { today: "2027-03-02" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listFeeStatements(db, ownerB, { farmId: farmA, today: "2027-03-02" })).rejects.toBeInstanceOf(ForbiddenError);
    const { statements } = await listFeeStatements(db, owner, { today: "2027-03-02" });
    await expect(getFeeStatement(db, ownerB, statements[0].id, { today: "2027-03-02" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getFeeStatement(db, staff, statements[0].id, { today: "2027-03-02" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(allFeeStatements(db, owner, { today: "2027-03-02" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("the printed statement has the farm's address and the month's invoices", async () => {
    const { statements } = await listFeeStatements(db, owner, { today: "2027-03-02" });
    const s = await getFeeStatement(db, owner, statements[0].id, { today: "2027-03-02" });
    expect(s.farm).toMatchObject({ name: "Alpha Farm", address: ["Home Farm", "Newbury", "RG14 1AA"] });
    expect(s.invoices.map((i) => i.invoiceDate)).toEqual(["2027-02-02", "2027-02-27"]);
    expect(s.statement.isCurrent).toBe(true);
  });

  it("only ZMMC records payments; ops can", async () => {
    const { statements } = await listFeeStatements(db, owner, { today: "2027-03-02" });
    const jan = statements.find((s) => s.month === "2027-01")!;
    await expect(recordFeePayment(db, owner, { statementId: jan.id, paidOn: "2027-02-10", today: "2027-03-02" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(recordFeePayment(db, ops, { statementId: jan.id, paidOn: "2027-03-10", today: "2027-03-02" })).rejects.toThrow(/future/);
    await expect(recordFeePayment(db, ops, { statementId: jan.id, paidOn: "2027-01-10", today: "2027-03-02" })).rejects.toThrow(/before/);
    await recordFeePayment(db, ops, { statementId: jan.id, paidOn: "2027-02-10", today: "2027-03-02" });
    const after = await listFeeStatements(db, owner, { today: "2027-03-02" });
    expect(after.statements.find((s) => s.month === "2027-01")!.status).toBe("paid");
    expect(after.outstandingPence).toBe(18_770);
  });

  it("overdue once the due date passes, on the farm and in the network totals", async () => {
    const s = await listFeeStatements(db, owner, { today: "2027-04-01" });
    expect(s.statements.find((x) => x.month === "2027-02")!.status).toBe("overdue");
    expect(s.overduePence).toBe(18_770);
    const n = await networkFees(db, ops, { today: "2027-04-01" });
    expect(n.rows.find((r) => r.farmId === farmA)).toMatchObject({ overduePence: 18_770 });
    const all = await allFeeStatements(db, ops, { today: "2027-04-01" });
    expect(all.statements.every((x) => x.status !== "paid")).toBe(true);
    expect(all.overduePence).toBeGreaterThanOrEqual(18_770);
  });
});

describe("reissuing a statement", () => {
  it("an invoice dated in a month after its statement was made is flagged", async () => {
    await invoice(farmA, owner.userId, "2027-02-28", 10_000);
    const s = await listFeeStatements(db, owner, { today: "2027-03-05" });
    expect(s.statements.find((x) => x.month === "2027-02")!.revenueNow).toBe(233_456);
  });

  it("zmmc_admin only, unpaid only, with a reason; the old statement is kept", async () => {
    const { statements } = await listFeeStatements(db, owner, { today: "2027-03-05" });
    const feb = statements.find((x) => x.month === "2027-02")!;
    const jan = statements.find((x) => x.month === "2027-01")!;
    await expect(replaceFeeStatement(db, ops, { statementId: feb.id, reason: "Late invoice", today: "2027-03-05" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(replaceFeeStatement(db, admin, { statementId: jan.id, reason: "Late invoice", today: "2027-03-05" })).rejects.toThrow(/paid/);
    await expect(replaceFeeStatement(db, admin, { statementId: feb.id, reason: " ", today: "2027-03-05" })).rejects.toThrow(/why/);
    const created = await replaceFeeStatement(db, admin, { statementId: feb.id, reason: "Late invoice", today: "2027-03-05" });
    // February's rates are now 5% and 2% (changed above), so the reissue uses them.
    expect(created).toMatchObject({ revenuePence: 233_456, invoiceCount: 3, msfPence: 11_673, levyPence: 4669, vatPence: 3268, totalPence: 19_610, statementDate: "2027-03-05", dueDate: "2027-04-04" });
    const old = await getFeeStatement(db, ops, feb.id, { today: "2027-03-05" });
    expect(old.statement).toMatchObject({ isCurrent: false, replaceReason: "Late invoice" });
    expect(old.replacement?.id).toBe(created.id);
    await expect(recordFeePayment(db, ops, { statementId: feb.id, paidOn: "2027-03-05", today: "2027-03-05" })).rejects.toThrow(/replaced/);
    const list = await listFeeStatements(db, owner, { today: "2027-03-05" });
    // March's was made when the April check above looked.
    expect(list.statements.map((x) => x.month)).toEqual(["2027-03", "2027-02", "2027-01"]);
    expect(list.statements[1]).toMatchObject({ id: created.id, revenueNow: null });
  });
});

describe("VAT", () => {
  it("20% on the MSF and levy together, rounded to the penny", () => {
    expect(withVat({ msfPence: 13_407, levyPence: 2235 })).toEqual({ netPence: 15_642, vatRateBps: 2000, vatPence: 3128, grossPence: 18_770 });
  });
});

describe("ZMMC details", () => {
  it("zmmc_admin only; checked and tidied", async () => {
    await expect(saveZmmcDetails(db, ops, { zmmcName: "ZMMC Ltd" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveZmmcDetails(db, owner, { zmmcName: "ZMMC Ltd" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveZmmcDetails(db, admin, { bankSortCode: "12345" })).rejects.toThrow(/sort code/);
    await expect(saveZmmcDetails(db, admin, { bankAccountNumber: "1234" })).rejects.toThrow(/eight digits/);
    await expect(saveZmmcDetails(db, admin, { zmmcVatNumber: "nope" })).rejects.toThrow(/VAT number/);
    expect(missingZmmcDetails(await getZmmcDetails(db))).toContain("VAT number");
    await saveZmmcDetails(db, admin, {
      zmmcName: "Example Co Ltd",
      zmmcAddress: "1 Road\nTown",
      zmmcVatNumber: "gb 123 4567 89",
      bankAccountName: "Example Co Ltd",
      bankSortCode: "123456",
      bankAccountNumber: "12345678",
    });
    const d = await getZmmcDetails(db);
    expect(d).toMatchObject({ zmmcVatNumber: "GB 123 4567 89", bankSortCode: "12-34-56" });
    expect(missingZmmcDetails(d)).toEqual([]);
  });
});

describe("emailing statements", () => {
  it("each unpaid current statement is claimed once, to the farm's owners", async () => {
    const first = await claimStatementsToEmail(db);
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((s) => s.to.includes("o@a.example"))).toBe(true);
    // Paid and replaced statements are not sent.
    const paid = await db.select().from(feeStatements).where(eq(feeStatements.isCurrent, false));
    expect(first.some((s) => paid.some((p) => p.id === s.id))).toBe(false);
    expect(first.some((s) => s.month === "2027-01")).toBe(false);
    expect(await claimStatementsToEmail(db)).toEqual([]);
    // A failed send is released and tried again.
    await releaseStatementEmail(db, first[0].id);
    expect((await claimStatementsToEmail(db)).map((s) => s.id)).toEqual([first[0].id]);
  });
});
