/**
 * Slaughter Assist rules, shared by the iPads and the server. Pure functions, tested in assist.test.ts.
 *
 * An iPad turns every tap into an event with its own id, keeps it until the server has it, and
 * shows the server's state with its unsent events applied on top. So the screen never waits for a
 * signal, and sending an event twice changes nothing.
 */
import { isIsoDate } from "./dates";
import { parseCph } from "./farm-profile";
import type { UnfitReason } from "./slaughter";

export const BLEED_SECONDS = 90;
export const CONES = 5;

export const STATIONS = ["slaughter", "evisceration", "clean_room"] as const;
export type Station = (typeof STATIONS)[number];

/** Reasons a bird can be rejected for at the cones. Dead on arrival is counted in the FCI instead. */
export const REJECT_REASONS = [
  { value: "bruising", label: "Bruising" },
  { value: "skin_damage", label: "Skin damage or tear" },
  { value: "abscess_infection", label: "Abscess, infection or disease" },
  { value: "ascites", label: "Ascites (fluid)" },
  { value: "broken_bone", label: "Broken bone" },
  { value: "other", label: "Other" },
] as const satisfies readonly { value: UnfitReason; label: string }[];
export type RejectReason = (typeof REJECT_REASONS)[number]["value"];

/** Class 3, unless the bird shows signs of disease or the FSA vet instructs class 2 (Harry, 23/12/2026). */
export function wasteClass(reason: RejectReason, vetInstructed: boolean): 2 | 3 {
  return reason === "abscess_infection" || vetInstructed ? 2 : 3;
}

export type StunnerUnit = "main" | "backup";
export function stunnerChecks(unit: StunnerUnit): string[] {
  return [
    "Clean and dry, with no damage to the cable or electrodes",
    "Switches on, and shows the volts, current and time",
    "Current is 240 mA or more",
    unit === "main" ? "Back-up stunner is close by and working" : "Another back-up is close by and working",
  ];
}

export const SALMONELLA = [
  { value: "negative", label: "Negative" },
  { value: "positive", label: "Positive" },
  { value: "not_tested", label: "Not tested" },
] as const;

/** The food chain information typed in for birds that are not one of the farm's batches. */
export type BirdSource = {
  ownBirds: boolean;
  farmName: string;
  cph: string | null;
  address: string | null;
  producerName: string | null;
  producerPhone: string | null;
  vetPractice: string | null;
  batchRef: string;
  breed: string;
  ageWeeks: number;
  birdsSet: number | null;
  /** Null: none given. */
  medicines: string | null;
  withdrawalEnded: string | null;
  salmonella: (typeof SALMONELLA)[number]["value"];
  salmonellaTestedOn: string | null;
  /** Null: no disease and no more deaths than usual. */
  healthNotes: string | null;
};

/** Does the FCI say something the FSA vet has to see before slaughter? */
export const needsVet = (source: Pick<BirdSource, "salmonella" | "healthNotes">) => source.salmonella === "positive" || source.healthNotes !== null;

/** What the slaughter-man ticks. */
export function fciChecks(source: BirdSource | null): string[] {
  return [
    source && !source.ownBirds ? "Details match the FCI signed by the producer" : "Farm, CPH and bird numbers are correct",
    "Medicine withdrawal periods are finished",
    source && needsVet(source) ? "A vet has seen the FCI and agreed to slaughter" : "No signs of disease in the flock",
  ];
}

export const NOT_APPROVED = "Only FSA approved sites can slaughter another farm's birds.";

/** Trims and checks what was typed. The iPad shows the first problem for the page it is on; the server checks it all again. */
export function checkSource(input: BirdSource, today: string): { source: BirdSource } | { error: string; field: keyof BirdSource } {
  const text = (value: string | null, max = 200) => value?.trim().replace(/\s+/g, " ").slice(0, max) || null;
  const s: BirdSource = {
    ...input,
    farmName: text(input.farmName, 120) ?? "",
    cph: input.cph?.trim() ? parseCph(input.cph) : null,
    address: text(input.address),
    producerName: text(input.producerName, 120),
    producerPhone: text(input.producerPhone, 40),
    vetPractice: text(input.vetPractice),
    batchRef: text(input.batchRef, 40) ?? "",
    breed: text(input.breed, 60) ?? "",
    medicines: input.medicines === null ? null : (text(input.medicines, 500) ?? ""),
    withdrawalEnded: input.medicines === null ? null : input.withdrawalEnded,
    salmonellaTestedOn: input.salmonella === "not_tested" ? null : input.salmonellaTestedOn,
    healthNotes: input.healthNotes === null ? null : (text(input.healthNotes, 500) ?? ""),
  };
  const bad = (field: keyof BirdSource, error: string) => ({ field, error });
  if (!s.ownBirds) {
    if (!s.farmName) return bad("farmName", "Enter the farm's name");
    if (!s.cph) return bad("cph", "Enter the CPH: nine numbers");
    if (!s.address) return bad("address", "Enter the farm's address");
    if (!s.producerName) return bad("producerName", "Enter the producer's name");
    if (!s.producerPhone || !/^[0-9+()\s-]{7,40}$/.test(s.producerPhone)) return bad("producerPhone", "Enter the producer's phone number");
    if (!s.vetPractice) return bad("vetPractice", "Enter the farm's vet");
  }
  if (!s.batchRef) return bad("batchRef", "Enter a batch or house");
  if (!s.breed) return bad("breed", "Enter the breed");
  if (!Number.isInteger(s.ageWeeks) || s.ageWeeks < 1 || s.ageWeeks > 200) return bad("ageWeeks", "Enter the age in weeks");
  if (s.birdsSet !== null && (!Number.isInteger(s.birdsSet) || s.birdsSet < 1 || s.birdsSet > 100_000)) return bad("birdsSet", "Check the birds set");
  if (s.medicines !== null) {
    if (!s.medicines) return bad("medicines", "Enter the medicines given");
    if (!s.withdrawalEnded || !isIsoDate(s.withdrawalEnded)) return bad("withdrawalEnded", "Enter when withdrawal ended");
    if (s.withdrawalEnded > today) return bad("withdrawalEnded", "Withdrawal has not ended: do not slaughter these birds");
  }
  if (s.salmonella !== "not_tested" && (!s.salmonellaTestedOn || !isIsoDate(s.salmonellaTestedOn) || s.salmonellaTestedOn > today)) return bad("salmonellaTestedOn", "Enter the date of the salmonella test");
  if (s.healthNotes === "") return bad("healthNotes", "Say what was seen");
  return { source: s };
}

type Base = { id: string; at: string; personId: string };
export type AssistEvent = Base &
  (
    | { type: "stunner"; unit: StunnerUnit; ok: boolean }
    | { type: "fci"; birdsReceived: number; deadOnArrival: number }
    | { type: "fill"; cone: number }
    | { type: "out"; fillId: string; reject: { reason: RejectReason; vet: boolean } | null }
    | { type: "undo"; target: "fill" | "out"; targetId: string }
  );

export type DayState = {
  id: string;
  date: string;
  finishedAt: string | null;
  /** The birds being slaughtered: one of the farm's batches, or with `source` set, birds whose details were typed in. */
  batch: { id: string; code: string; breed: string; arrivalDate: string | null; birdsSet: number | null; source: BirdSource | null } | null;
  stunner: { ok: boolean; unit: StunnerUnit; at: string } | null;
  fci: { birdsReceived: number; deadOnArrival: number; at: string } | null;
  /** When the first bird went in a cone. */
  startedAt: string | null;
  cones: { fillId: string; cone: number; startedAt: string }[];
  passed: number;
  rejected: number;
  /** Recent birds taken out of a cone, so an undo can put one back. */
  recentOut: { id: string; fillId: string; cone: number; startedAt: string; fit: boolean }[];
};

/** The day as it will be once these events are saved. */
export function applyEvents(day: DayState, events: readonly AssistEvent[]): DayState {
  return events.reduce<DayState>((d, e) => {
    switch (e.type) {
      case "stunner":
        return { ...d, stunner: { ok: e.ok, unit: e.unit, at: e.at } };
      case "fci":
        return { ...d, fci: { birdsReceived: e.birdsReceived, deadOnArrival: e.deadOnArrival, at: e.at } };
      case "fill":
        if (d.cones.some((c) => c.fillId === e.id)) return d;
        return { ...d, startedAt: d.startedAt ?? e.at, cones: [...d.cones, { fillId: e.id, cone: e.cone, startedAt: e.at }] };
      case "out": {
        const fill = d.cones.find((c) => c.fillId === e.fillId);
        if (!fill) return d;
        return {
          ...d,
          cones: d.cones.filter((c) => c !== fill),
          passed: d.passed + (e.reject ? 0 : 1),
          rejected: d.rejected + (e.reject ? 1 : 0),
          recentOut: [{ id: e.id, fillId: fill.fillId, cone: fill.cone, startedAt: fill.startedAt, fit: !e.reject }, ...d.recentOut],
        };
      }
      case "undo": {
        if (e.target === "fill") return { ...d, cones: d.cones.filter((c) => c.fillId !== e.targetId) };
        const out = d.recentOut.find((o) => o.id === e.targetId);
        if (!out) return d;
        return {
          ...d,
          cones: [...d.cones, { fillId: out.fillId, cone: out.cone, startedAt: out.startedAt }],
          passed: d.passed - (out.fit ? 1 : 0),
          rejected: d.rejected - (out.fit ? 0 : 1),
          recentOut: d.recentOut.filter((o) => o !== out),
        };
      }
    }
  }, day);
}

/** Live birds not yet in a cone. Null until the FCI is confirmed. Below zero means more birds than were counted in. */
export function birdsToGo(day: DayState): number | null {
  return day.fci ? day.fci.birdsReceived - day.fci.deadOnArrival - day.passed - day.rejected - day.cones.length : null;
}

/** Share of the birds set that did not reach slaughter. Dead on arrival is counted separately. */
export function mortalityPercent(birdsSet: number, birdsReceived: number): number {
  return birdsSet > 0 ? Math.max(0, (100 * (birdsSet - birdsReceived)) / birdsSet) : 0;
}

export type ConeView = { state: "empty" } | { state: "bleeding" | "ready"; seconds: number; fillId: string };

/** What a cone shows now: seconds left to bleed, or seconds since it was ready. Works in milliseconds, so never early. */
export function coneView(day: DayState, cone: number, now: number): ConeView {
  const fill = day.cones.find((c) => c.cone === cone);
  if (!fill) return { state: "empty" };
  const left = new Date(fill.startedAt).getTime() + BLEED_SECONDS * 1000 - now;
  return left > 0 ? { state: "bleeding", seconds: Math.min(BLEED_SECONDS, Math.ceil(left / 1000)), fillId: fill.fillId } : { state: "ready", seconds: Math.floor(Math.abs(left) / 1000), fillId: fill.fillId };
}

/** "1:05" */
export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** What the iPads get back from the server. */
export type AssistState = {
  serverTime: string;
  /** Staging only: a finished day can be put aside to practise again. */
  practice: boolean;
  device: { id: string; name: string };
  farm: { name: string; cph: string | null; fsaApprovalNumber: string | null };
  people: { id: string; name: string }[];
  presence: { station: Station; personId: string; thisDevice: boolean }[];
  /** Batches to choose from, when today's slaughter has none yet or has not started. */
  batches: { id: string; code: string; breed: string; arrivalDate: string | null; birdsSet: number; dueThisWeek: boolean }[];
  day: DayState | null;
};
