import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { deliveryChecks, farms, users, vanLoadOrders } from "@/db/schema";
import type { VanEvent } from "@/lib/van";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  NotFoundError,
  createCustomer,
  createOrder,
  createPackagingDay,
  createSeason,
  createSlaughterDay,
  getDeliveryReceipt,
  getSlaughterReport,
  getVanDay,
  listProducts,
  recordVanEvents,
  recordWeights,
  setOrderStatus,
} from "./index";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let driver: Actor;
let ownerB: Actor;
let dayId: string;
let slaughterId: string;
let farmId: string;
const order: Record<string, string> = {};

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const ev = <T extends VanEvent["type"]>(type: T, minutesAgo: number, rest: Omit<Extract<VanEvent, { type: T }>, "id" | "at" | "type">) => ({ type, id: randomUUID(), at: at(minutesAgo), ...rest }) as Extract<VanEvent, { type: T }>;
const send = (events: VanEvent[], actor = driver) => recordVanEvents(db, actor, { packagingDayId: dayId, events });

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, b] = await db.insert(farms).values([{ name: "Alpha Farm" }, { name: "Bravo Farm" }]).returning();
  farmId = a.id;
  const rows = await db
    .insert(users)
    .values([
      { email: "owner@a.example", name: "Olive", role: "farm_owner", farmId: a.id },
      { email: "alex@a.example", name: "Alex", role: "farm_staff", farmId: a.id },
      { email: "owner@b.example", role: "farm_owner", farmId: b.id },
    ])
    .returning();
  owner = { userId: rows[0].id, role: "farm_owner", farmId: a.id };
  driver = { userId: rows[1].id, role: "farm_staff", farmId: a.id };
  ownerB = { userId: rows[2].id, role: "farm_owner", farmId: b.id };
  const today = new Date().toISOString().slice(0, 10);
  const season = await createSeason(db, owner, { year: Number(today.slice(0, 4)), name: "Now", makeCurrent: true });
  slaughterId = (await createSlaughterDay(db, owner, { seasonId: season.id, date: today })).id;
  dayId = (await createPackagingDay(db, owner, { seasonId: season.id, date: today, slaughterDayId: slaughterId })).id;
  const product = (await listProducts(db, owner)).find((p) => p.kind === "whole_packed")!;
  for (const name of ["Butcher", "Farm Shop", "Kitchen", "Late"]) {
    const customer = await createCustomer(db, owner, { name, email: name === "Butcher" ? "butcher@example.com" : null });
    const { id } = await createOrder(db, owner, { packagingDayId: dayId, customerId: customer.id, items: [{ productId: product.id, requestedBirds: 2 }] });
    order[name] = id;
    if (name === "Late") continue;
    await recordWeights(db, owner, { orderId: id, entries: [2000, 2100].map((weightGrams) => ({ id: randomUUID(), productId: product.id, weightGrams, weighedAt: at(300) })) });
    await setOrderStatus(db, owner, { orderId: id, status: "packed" });
  }
});
afterAll(() => close());

describe("van delivery", () => {
  let run: Extract<VanEvent, { type: "load" }>;

  it("a warm bird, an unpacked order or another farm stops the van", async () => {
    const warm = ev("load", 200, { birdC: 4.1, vanC: 3, orderIds: [order.Butcher] });
    const unpacked = ev("load", 200, { birdC: 3, vanC: 3, orderIds: [order.Late] });
    expect((await send([warm, unpacked])).problems.map((p) => p.error)).toEqual([expect.stringMatching(/above 4/), expect.stringMatching(/not marked packed/)]);
    await expect(send([], ownerB)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getVanDay(db, ownerB, dayId)).rejects.toBeInstanceOf(NotFoundError);
    // The reading that stopped it is kept.
    const stopped = ev("load", 190, { birdC: 4.6, vanC: 5.2, orderIds: [] });
    expect((await send([stopped])).stored).toEqual([stopped.id]);
  });

  it("a load is stored once, and an order goes on one van", async () => {
    run = ev("load", 180, { birdC: 2.8, vanC: 3.1, orderIds: [order.Butcher, order["Farm Shop"], order.Kitchen] });
    expect((await send([run])).stored).toEqual([run.id]);
    expect((await send([run])).stored).toEqual([run.id]);
    expect(await db.select().from(vanLoadOrders)).toHaveLength(3);
    const second = await send([ev("load", 170, { birdC: 3, vanC: 3, orderIds: [order.Butcher] })], owner);
    expect(second.problems[0].error).toBe("Butcher is already on Alex's van.");
    const day = await getVanDay(db, { ...driver, name: "Alex" }, dayId, farmId);
    expect(day.orders.find((o) => o.id === order.Butcher)).toMatchObject({ birds: 2, grams: 4100, packed: true });
    expect(JSON.stringify(day)).not.toMatch(/pence|price/i);
  });

  it("a cold van hands over without a probe, once, and the receipt says so", async () => {
    const drop = ev("deliver", 150, { loadId: run.id, orderId: order.Butcher, vanC: 3.6, birdC: null, receivedBy: " R. Example " });
    expect(await send([drop])).toMatchObject({ stored: [drop.id], delivered: [drop.id], problems: [] });
    // Sent again after a dropped connection: no second receipt.
    expect(await send([drop])).toMatchObject({ stored: [drop.id], delivered: [] });
    expect((await send([{ ...drop, id: randomUUID() }])).problems[0].error).toMatch(/already been delivered/);
    expect(await getDeliveryReceipt(db, driver, drop.id)).toMatchObject({ customer: "Butcher", receiptTo: "butcher@example.com", driver: "Alex", item: { birds: 2, grams: 4100 }, check: { receivedBy: "R. Example" } });
    await expect(getDeliveryReceipt(db, ownerB, drop.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("a warm van needs a cold bird, and a warm bird is never handed over", async () => {
    const stop = { loadId: run.id, orderId: order["Farm Shop"] };
    const refused = await send([
      ev("deliver", 120, { ...stop, vanC: 5.2, birdC: null, receivedBy: "Jo" }),
      ev("deliver", 120, { ...stop, vanC: 5.2, birdC: 4.4, receivedBy: "Jo" }),
      ev("deliver", 120, { ...stop, vanC: 3.2, birdC: null, receivedBy: "  " }),
    ]);
    expect(refused.problems.map((p) => p.error)).toEqual([expect.stringMatching(/Probe a bird/), expect.stringMatching(/cannot be handed over/), expect.stringMatching(/name/)]);
    expect((await send([ev("hold", 118, { ...stop, vanC: 6.8, birdC: 4.6 })])).problems).toEqual([]);
    // Once a bird has been warm, a cold van alone is not enough.
    expect((await send([ev("deliver", 110, { ...stop, vanC: 3.9, birdC: null, receivedBy: "Jo" })])).problems[0].error).toMatch(/too warm here/);
    expect((await send([ev("deliver", 105, { ...stop, vanC: 5, birdC: 3.4, receivedBy: "Jo" })])).problems).toEqual([]);
  });

  it("an order taken back can go out again", async () => {
    const back = ev("bring_back", 90, { loadId: run.id, orderId: order.Kitchen, reason: "Nobody there" });
    expect((await send([back, ev("load", 30, { birdC: 3, vanC: 2.9, orderIds: [order.Kitchen] })])).problems).toEqual([]);
    expect(await db.select().from(deliveryChecks)).toHaveLength(4);
  });

  it("the inspector's report carries on to the customer", async () => {
    const r = await getSlaughterReport(db, owner, slaughterId);
    expect(r.van).toMatchObject({ orders: 4, birds: 4, highest: 6.8, who: "Alex" });
    expect(r.van.deliveries.map((d) => d.receivedBy)).toEqual(["R. Example", "Jo"]);
    expect(r.checks.find((c) => c.check === "Birds at loading")).toMatchObject({ ok: false, result: "2.8 to 4.6 °C" });
    expect(r.issues.map((i) => `${i.what} | ${i.done}`)).toEqual([
      expect.stringMatching(/^Bird at 4\.6 °C when loading the van\. Alex \| Van held\. Left .* with a bird at 2\.8 °C$/),
      expect.stringMatching(/entries made without signal/),
      expect.stringMatching(/^Bird at 4\.6 °C at Farm Shop, van 6\.8 °C\. Alex \| Second bird probed at 3\.4 °C, handed over/),
      "Not delivered to Kitchen. Alex | Nobody there. Taken back to the farm",
    ]);
    expect(r.log.filter((e) => e.stage === "Van")).toHaveLength(7);
  });
});
