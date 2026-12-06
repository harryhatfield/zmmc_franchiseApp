import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { farms, users } from "@/db/schema";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  NotFoundError,
  addExtraProduct,
  createCustomer,
  createInvoicesForDay,
  createOrder,
  createPackagingDay,
  createSeason,
  deleteDraftInvoice,
  exportDayToXero,
  getOrder,
  getPackagingDay,
  listCustomerNames,
  listCustomers,
  listProducts,
  recordWeights,
  removeWeight,
  setCustomerPrices,
  setOrderStatus,
  updateInvoiceSettings,
  updateProduct,
} from ".";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let ops: Actor;
let admin: Actor;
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
  admin = { userId: rows[4].id, role: "zmmc_admin", farmId: null };
});

afterAll(async () => {
  await close();
});

const w = (productId: string, kg: number) => ({ id: randomUUID(), productId, weightGrams: Math.round(kg * 1000), weighedAt: new Date().toISOString() });

describe("packaging day to Xero", () => {
  let packed: string;
  let loose: string;
  let feet: string;
  let customerId: string;
  let dayId: string;
  let orderId: string;

  it("every farm gets packed and loose whole bird products; staff see no prices", async () => {
    const list = await listProducts(db, owner);
    expect(list.map((p) => p.kind)).toEqual(["whole_packed", "whole_loose"]);
    [packed, loose] = list.map((p) => p.id);
    await updateProduct(db, owner, { productId: packed, name: "Whole chicken, packed", pricePencePerKg: 750, active: true });
    await updateProduct(db, owner, { productId: loose, name: "Whole chicken, loose", pricePencePerKg: 700, active: false });
    feet = (await addExtraProduct(db, owner, { name: "Feet", pricePencePerKg: 150 })).id;
    const forStaff = await listProducts(db, staff);
    expect(forStaff).toHaveLength(3);
    expect(forStaff.every((p) => p.pricePencePerKg === null)).toBe(true);
    expect((await listProducts(db, owner)).find((p) => p.id === loose)?.active).toBe(true);
  });

  it("only the owner (or zmmc_admin) manages prices and customers", async () => {
    await expect(updateProduct(db, staff, { productId: packed, name: "x", pricePencePerKg: 1, active: true })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addExtraProduct(db, { ...ops, farmId: farmA }, { name: "Necks", pricePencePerKg: 100 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createCustomer(db, staff, { name: "Shop" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateProduct(db, ownerB, { productId: packed, name: "x", pricePencePerKg: 1, active: true })).rejects.toBeInstanceOf(ForbiddenError);
    const c = await createCustomer(db, owner, { name: "Smith's Butchers", email: "orders@smith.example", xeroContactName: "Smith Butchers Ltd" });
    customerId = c.id;
    await expect(createCustomer(db, owner, { name: "smith's butchers" })).rejects.toThrow(/already/);
    await setCustomerPrices(db, owner, { customerId, prices: [{ productId: packed, pricePencePerKg: 800 }] });
    expect((await listCustomers(db, { ...admin, farmId: farmA }))[0].ownPrices).toBe(1);
    expect(await listCustomerNames(db, staff)).toEqual([{ id: customerId, name: "Smith's Butchers" }]);
    expect(await listCustomerNames(db, ownerB)).toEqual([]);
  });

  it("staff take an order for a packaging day", async () => {
    const season = await createSeason(db, owner, { year: 2027, name: "2027", makeCurrent: true });
    dayId = (await createPackagingDay(db, staff, { seasonId: season.id, date: "2027-04-14" })).id;
    await expect(createPackagingDay(db, owner, { seasonId: season.id, date: "2027-04-14" })).rejects.toThrow(/already/);
    await expect(createOrder(db, staff, { packagingDayId: dayId, customerId, items: [] })).rejects.toThrow(/at least one/);
    orderId = (
      await createOrder(db, staff, {
        packagingDayId: dayId,
        customerId,
        reference: "PO 55",
        items: [{ productId: packed, requestedBirds: 2 }, { productId: loose, requestedBirds: 1 }, { productId: feet, requestedGrams: null }],
      })
    ).id;
    await expect(getOrder(db, ownerB, orderId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("weights are stored once, removed with a reason, never deleted", async () => {
    const entries = [w(packed, 2.345), w(packed, 2.655), w(loose, 2), w(feet, 1.5), w(packed, 2.2)];
    expect(await recordWeights(db, staff, { orderId, entries })).toHaveLength(5);
    expect(await recordWeights(db, staff, { orderId, entries })).toHaveLength(5); // resent: no duplicates
    await expect(recordWeights(db, staff, { orderId, entries: [w(packed, 23.45)] })).rejects.toThrow(/range/);
    await expect(recordWeights(db, ownerB, { orderId, entries: [w(packed, 2)] })).rejects.toBeInstanceOf(NotFoundError);
    await expect(removeWeight(db, staff, { weightId: entries[4].id, reason: " " })).rejects.toThrow(/why/);
    await removeWeight(db, staff, { weightId: entries[4].id, reason: "Typed twice" });
    const o = await getOrder(db, staff, orderId);
    expect(o.weights).toHaveLength(5);
    expect(o.weights.find((x) => x.id === entries[4].id)).toMatchObject({ isCurrent: false, correctionReason: "Typed twice" });
    expect(o.birds).toMatchObject({ count: 3, totalGrams: 7000, minGrams: 2000, maxGrams: 2655 });
    expect(o.invoice).toBeNull();
  });

  it("invoices need the settings, a packed order and prices", async () => {
    await expect(createInvoicesForDay(db, staff, dayId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createInvoicesForDay(db, owner, dayId)).rejects.toThrow(/invoice settings/);
    await updateInvoiceSettings(db, owner, { invoicePrefix: "AF-", nextInvoiceNumber: 1043, xeroSalesAccountCode: "200", paymentTermsDays: 14 });
    await expect(createInvoicesForDay(db, owner, dayId)).rejects.toThrow(/No packed orders/);
    await setOrderStatus(db, staff, { orderId, status: "packed" });
    expect(await createInvoicesForDay(db, owner, dayId)).toEqual({ created: 1 });
    const o = await getOrder(db, owner, orderId);
    expect(o.order.status).toBe("invoiced");
    expect(o.invoice).toMatchObject({ number: "AF-1043", totalPence: 4000 + 1400 + 225 });
    expect(o.invoice?.lines.map((l) => l.description)).toEqual(["Whole chicken, packed: 2 birds", "Whole chicken, loose: 1 bird", "Feet"]);
    expect((await getOrder(db, staff, orderId)).invoice?.totalPence).toBeNull();
    await expect(recordWeights(db, staff, { orderId, entries: [w(packed, 2)] })).rejects.toThrow(/invoiced/);
  });

  it("a draft invoice can be undone; an exported one cannot", async () => {
    await deleteDraftInvoice(db, owner, orderId);
    expect((await getOrder(db, owner, orderId)).order.status).toBe("packed");
    expect(await createInvoicesForDay(db, owner, dayId)).toEqual({ created: 1 });
    expect((await getOrder(db, owner, orderId)).invoice?.number).toBe("AF-1044");
    await expect(exportDayToXero(db, staff, dayId, { onlyNew: true })).rejects.toBeInstanceOf(ForbiddenError);
    const out = await exportDayToXero(db, owner, dayId, { onlyNew: true });
    expect(out.accountCode).toBe("200");
    expect(out.invoices).toEqual([
      expect.objectContaining({ contactName: "Smith Butchers Ltd", number: "AF-1044", reference: "PO 55", invoiceDate: "2027-04-14", dueDate: "2027-04-28" }),
    ]);
    expect(out.invoices[0].lines).toHaveLength(3);
    expect((await exportDayToXero(db, owner, dayId, { onlyNew: true })).invoices).toEqual([]);
    await expect(deleteDraftInvoice(db, owner, orderId)).rejects.toThrow(/exported/);
  });

  it("the day summary totals current weights", async () => {
    const day = await getPackagingDay(db, staff, dayId);
    expect(day.summary.birds).toMatchObject({ count: 3, totalGrams: 7000, averageGrams: 2333 });
    expect(day.summary.byProduct.map((p) => [p.name, p.count])).toEqual([
      ["Whole chicken, packed", 2],
      ["Whole chicken, loose", 1],
      ["Feet", 1],
    ]);
    expect(day.orders[0].invoiceTotal).toBeNull();
    expect((await getPackagingDay(db, owner, dayId)).orders[0].invoiceTotal).toBe(5625);
  });
});
