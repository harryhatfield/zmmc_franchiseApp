/**
 * Van delivery: what the driver's phone and the server both work from. Pure, unit tested in
 * van.test.ts. Each step is an event with its own id, kept on the phone until the server has it.
 */
import { FRIDGE_LIMIT_C } from "./slaughter";

/** Birds must be at or below this from storage to hand over (853/2004, approved plants). */
export const VAN_LIMIT_C = FRIDGE_LIMIT_C;

export const NOT_DELIVERED_REASONS = ["Birds too warm", "Nobody there", "Customer refused them", "Could not get there"] as const;
export type NotDeliveredReason = (typeof NOT_DELIVERED_REASONS)[number];

type Base = { id: string; at: string };
export type VanEvent =
  /** Birds probed and orders put on. With no orders it is a check that stopped the van leaving. */
  | (Base & { type: "load"; birdC: number; vanC: number; orderIds: string[] })
  /** At the customer: handed over. The bird is only probed when the van is above the limit. */
  | (Base & { type: "deliver"; loadId: string; orderId: string; vanC: number; birdC: number | null; receivedBy: string })
  /** At the customer: a bird was above the limit, so nothing was handed over. */
  | (Base & { type: "hold"; loadId: string; orderId: string; vanC: number; birdC: number })
  | (Base & { type: "bring_back"; loadId: string; orderId: string; reason: NotDeliveredReason });

export type VanOrder = { id: string; customer: string; address: string[]; phone: string | null; receiptTo: string | null; birds: number; grams: number; packed: boolean };
export type VanLoad = { id: string; at: string; driver: string; mine: boolean; birdC: number; vanC: number; orderIds: string[] };
export type VanCheck = { id: string; at: string; loadId: string; orderId: string; outcome: "delivered" | "held" | "not_delivered"; vanC: number | null; birdC: number | null; receivedBy: string | null; reason: string | null };
export type VanDay = { id: string; date: string; batch: string | null; farmName: string; farmPhone: string | null; driver: string; orders: VanOrder[]; loads: VanLoad[]; checks: VanCheck[] };

/** The day with the phone's own waiting steps added, so the driver never waits for a signal. */
export function applyVanEvents(day: VanDay, events: readonly VanEvent[]): VanDay {
  const loads = [...day.loads];
  const checks = [...day.checks];
  for (const e of events) {
    if (loads.some((l) => l.id === e.id) || checks.some((c) => c.id === e.id)) continue;
    if (e.type === "load") {
      loads.push({ id: e.id, at: e.at, driver: day.driver, mine: true, birdC: e.birdC, vanC: e.vanC, orderIds: e.orderIds });
      continue;
    }
    const base = { id: e.id, at: e.at, loadId: e.loadId, orderId: e.orderId };
    if (e.type === "deliver") checks.push({ ...base, outcome: "delivered", vanC: e.vanC, birdC: e.birdC, receivedBy: e.receivedBy, reason: null });
    else if (e.type === "hold") checks.push({ ...base, outcome: "held", vanC: e.vanC, birdC: e.birdC, receivedBy: null, reason: null });
    else checks.push({ ...base, outcome: "not_delivered", vanC: null, birdC: null, receivedBy: null, reason: e.reason });
  }
  return { ...day, loads, checks };
}

/** Where an order stands: at the farm, on a van, or delivered. One brought back is at the farm again. */
export function orderPlace(day: Pick<VanDay, "loads" | "checks">, orderId: string): { at: "farm" | "van" | "delivered"; load: VanLoad | null; end: VanCheck | null } {
  const load = day.loads.filter((l) => l.orderIds.includes(orderId)).sort((a, b) => a.at.localeCompare(b.at)).at(-1) ?? null;
  if (!load) return { at: "farm", load: null, end: null };
  const end = day.checks.find((c) => c.loadId === load.id && c.orderId === orderId && c.outcome !== "held") ?? null;
  if (!end) return { at: "van", load, end: null };
  return end.outcome === "delivered" ? { at: "delivered", load, end } : { at: "farm", load, end };
}

/** The run this driver is on now: their latest load with an order still to hand over. */
export function currentRun(day: VanDay): VanLoad | null {
  return day.loads.filter((l) => l.mine && l.orderIds.some((id) => { const p = orderPlace(day, id); return p.at === "van" && p.load?.id === l.id; })).sort((a, b) => a.at.localeCompare(b.at)).at(-1) ?? null;
}

/** Van temperatures on a run, in order: at loading, then at each stop. */
export function vanReadings(day: VanDay, load: VanLoad): { label: string; vanC: number; at: string }[] {
  const stops = day.checks.filter((c) => c.loadId === load.id && c.vanC !== null).sort((a, b) => a.at.localeCompare(b.at));
  return [{ label: "Loaded", vanC: load.vanC, at: load.at }, ...stops.map((c) => ({ label: day.orders.find((o) => o.id === c.orderId)?.customer ?? "Stop", vanC: c.vanC!, at: c.at }))];
}
