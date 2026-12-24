import { describe, expect, it } from "vitest";
import { type VanDay, type VanEvent, applyVanEvents, currentRun, orderPlace, vanReadings } from "./van";

const order = (id: string) => ({ id, customer: `Customer ${id}`, address: [], phone: null, receiptTo: null, birds: 10, grams: 20_000, packed: true });
const day: VanDay = { id: "d", date: "2026-12-23", batch: "0126", farmName: "F", farmPhone: null, driver: "Alex", orders: [order("a"), order("b")], loads: [], checks: [] };
const load: VanEvent = { type: "load", id: "l1", at: "2026-12-23T10:00:00Z", birdC: 2.8, vanC: 3.1, orderIds: ["a", "b"] };
const deliver: VanEvent = { type: "deliver", id: "c1", at: "2026-12-23T11:00:00Z", loadId: "l1", orderId: "a", vanC: 3.5, birdC: null, receivedBy: "R. Example" };

describe("van delivery on the phone", () => {
  it("shows steps before they are sent, once each", () => {
    const loaded = applyVanEvents(day, [load]);
    expect(currentRun(loaded)?.id).toBe("l1");
    expect(orderPlace(loaded, "a").at).toBe("van");
    const both = applyVanEvents(loaded, [load, deliver]);
    expect(both.loads).toHaveLength(1);
    expect(orderPlace(both, "a")).toMatchObject({ at: "delivered", end: { receivedBy: "R. Example" } });
    expect(vanReadings(both, both.loads[0]).map((r) => [r.label, r.vanC])).toEqual([["Loaded", 3.1], ["Customer a", 3.5]]);
  });

  it("a warm bird keeps the order on the van; one taken back can be loaded again", () => {
    const held = applyVanEvents(day, [load, deliver, { type: "hold", id: "c2", at: "2026-12-23T11:30:00Z", loadId: "l1", orderId: "b", vanC: 6, birdC: 5 }]);
    expect(orderPlace(held, "b").at).toBe("van");
    expect(currentRun(held)?.id).toBe("l1");
    const back = applyVanEvents(held, [{ type: "bring_back", id: "c3", at: "2026-12-23T11:40:00Z", loadId: "l1", orderId: "b", reason: "Birds too warm" }]);
    expect(orderPlace(back, "b").at).toBe("farm");
    expect(currentRun(back)).toBeNull();
    const again = applyVanEvents(back, [{ ...load, id: "l2", at: "2026-12-23T14:00:00Z", orderIds: ["b"] }]);
    expect(orderPlace(again, "b")).toMatchObject({ at: "van", load: { id: "l2" } });
  });

  it("another driver's load is not this phone's run", () => {
    expect(currentRun({ ...day, loads: [{ id: "x", at: load.at, driver: "Sam", mine: false, birdC: 3, vanC: 3, orderIds: ["a"] }] })).toBeNull();
  });
});
