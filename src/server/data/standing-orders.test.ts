import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { eq } from "drizzle-orm";
import { farms, seasons, users } from "@/db/schema";
import { addDays, mondayOf, todayInLondon } from "@/lib/dates";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  NotFoundError,
  addPlannedOrders,
  comingWeeks,
  createCustomer,
  createPackagingDay,
  createSeason,
  createStandingOrder,
  getPackagingDay,
  getStandingOrder,
  listProducts,
  listStandingOrders,
  plannedOrdersWaiting,
  setOrderStatus,
  setStandingOrderStopped,
  updateStandingOrder,
} from ".";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let farmA: string;
let packed: string;
let loose: string;
let seasonId: string;
let smith: string;
let jones: string;
const thisMonday = mondayOf(todayInLondon());
const week = (n: number, day = 2) => addDays(thisMonday, 7 * n + day); // Wednesday by default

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
    ])
    .returning();
  owner = { userId: rows[0].id, role: "farm_owner", farmId: a.id };
  staff = { userId: rows[1].id, role: "farm_staff", farmId: a.id };
  ownerB = { userId: rows[2].id, role: "farm_owner", farmId: b.id };
  [packed, loose] = (await listProducts(db, owner)).map((p) => p.id);
  seasonId = (await createSeason(db, owner, { year: Number(thisMonday.slice(0, 4)), name: "This season", makeCurrent: true })).id;
  // A season plan whose slaughter weeks run every week from this week (first delivery 9 weeks ago).
  await db
    .update(seasons)
    .set({ planTargetBirds: 10_000, planMortalityBps: 700, planChicksPerDelivery: 660, planFirstDelivery: addDays(thisMonday, -63), planGrowOutWeeks: [9, 10] })
    .where(eq(seasons.id, seasonId));
  smith = (await createCustomer(db, owner, { name: "Smith's Butchers" })).id;
  jones = (await createCustomer(db, owner, { name: "Jones Deli" })).id;
});

afterAll(async () => {
  await close();
});

describe("customers' planned orders", () => {
  it("the coming weeks are the season's slaughter weeks, not every week", async () => {
    const before = await comingWeeks(db, staff, { weeks: 40 });
    expect(before.season.planned).toBe(true);
    expect(before.weeks[0].monday).toBe(thisMonday);
    // 17 deliveries (613 birds each) make 34 slaughter weeks: when the plan ends, so do the weeks.
    expect(before.weeks.length).toBeLessThan(40);
    await db.update(seasons).set({ planTargetBirds: null }).where(eq(seasons.id, seasonId));
    const unplanned = await comingWeeks(db, staff);
    expect(unplanned).toMatchObject({ season: { planned: false }, weeks: [] });
    await db.update(seasons).set({ planTargetBirds: 10_000 }).where(eq(seasons.id, seasonId));
  });

  let weekly: string;
  let fortnightly: string;

  it("staff set up weekly, every two weeks and one-off orders", async () => {
    weekly = (await createStandingOrder(db, staff, { customerId: smith, frequency: "weekly", startDate: week(0), items: [{ productId: packed, requestedBirds: 20 }] })).id;
    fortnightly = (
      await createStandingOrder(db, staff, {
        customerId: jones,
        frequency: "fortnightly",
        startDate: week(1),
        items: [{ productId: packed, requestedBirds: 5 }, { productId: loose, requestedBirds: 10 }],
      })
    ).id;
    await createStandingOrder(db, owner, { customerId: jones, frequency: "once", startDate: week(2), endDate: week(9), items: [{ productId: loose, requestedBirds: 30 }] });

    await expect(createStandingOrder(db, staff, { customerId: smith, frequency: "weekly", startDate: week(0), items: [] })).rejects.toThrow(/at least one/);
    await expect(
      createStandingOrder(db, staff, { customerId: smith, frequency: "weekly", startDate: week(2), endDate: week(1), items: [{ productId: packed, requestedBirds: 1 }] }),
    ).rejects.toThrow(/before the first/);
    await expect(createStandingOrder(db, ownerB, { customerId: smith, frequency: "weekly", startDate: week(0), items: [{ productId: packed, requestedBirds: 1 }] })).rejects.toThrow();
    await expect(getStandingOrder(db, ownerB, weekly)).rejects.toBeInstanceOf(NotFoundError);

    const list = await listStandingOrders(db, staff);
    expect(list).toHaveLength(3);
    const once = list.find((l) => l.plan.frequency === "once")!;
    expect(once.plan.endDate).toBeNull(); // a one-off has no end date
    expect(once.nextWeeks).toEqual([mondayOf(week(2))]);
    expect(list.find((l) => l.plan.id === fortnightly)!.nextWeeks).toEqual([mondayOf(week(1)), mondayOf(week(3)), mondayOf(week(5))]);
  });

  it("the coming weeks add up birds packed and loose", async () => {
    const { weeks } = await comingWeeks(db, staff, { weeks: 4 });
    expect(weeks.map((w) => [w.packed, w.loose])).toEqual([
      [20, 0],
      [25, 10],
      [20, 30],
      [25, 10],
    ]);
  });

  it("a packaging day takes the orders due that week, once", async () => {
    const day = await createPackagingDay(db, staff, { seasonId, date: week(1) });
    expect(await plannedOrdersWaiting(db, farmA, day.date)).toBe(2);
    expect(await addPlannedOrders(db, staff, day.id)).toEqual({ added: 2 });
    expect(await addPlannedOrders(db, staff, day.id)).toEqual({ added: 0 });
    // A second packaging day in the same week doesn't get them again.
    const second = await createPackagingDay(db, staff, { seasonId, date: week(1, 4) });
    expect(await addPlannedOrders(db, staff, second.id)).toEqual({ added: 0 });

    const view = await getPackagingDay(db, staff, day.id);
    const jonesOrder = view.orders.find((o) => o.customerName === "Jones Deli")!;
    expect(jonesOrder.items.map((i) => i.requestedBirds).sort()).toEqual([10, 5]);

    // Cancelling one week's order leaves that week cancelled, and the coming weeks count it no more.
    await setOrderStatus(db, staff, { orderId: jonesOrder.order.id, status: "cancelled" });
    expect(await addPlannedOrders(db, staff, day.id)).toEqual({ added: 0 });
    const { weeks } = await comingWeeks(db, staff, { weeks: 2 });
    expect([weeks[1].packed, weeks[1].loose]).toEqual([20, 0]);
  });

  it("changing or stopping a plan affects weeks not yet made", async () => {
    await updateStandingOrder(db, staff, { standingOrderId: weekly, frequency: "weekly", startDate: week(0), items: [{ productId: packed, requestedBirds: 24 }] });
    await setStandingOrderStopped(db, owner, { standingOrderId: fortnightly, stopped: true });
    const { weeks } = await comingWeeks(db, staff, { weeks: 4 });
    expect(weeks.map((w) => [w.packed, w.loose])).toEqual([
      [24, 0],
      [20, 0], // already made into an order at 20
      [24, 30],
      [24, 0],
    ]);
    expect((await getStandingOrder(db, staff, weekly)).made).toHaveLength(1);
    expect(await listStandingOrders(db, staff)).toHaveLength(2);
    expect(await listStandingOrders(db, staff, { includeFinished: true })).toHaveLength(3);
  });
});
