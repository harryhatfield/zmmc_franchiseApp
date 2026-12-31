/**
 * Slaughter Assist rules, shared by the iPads and the server. Pure functions, tested in assist.test.ts.
 *
 * An iPad turns every tap into an event with its own id, keeps it until the server has it, and
 * shows the server's state with its unsent events applied on top. So the screen never waits for a
 * signal, and sending an event twice changes nothing.
 */
import { isIsoDate } from "./dates";
import { parseCph } from "./farm-profile";
import { FRIDGE_LIMIT_C, type UnfitReason, fridgeStatus } from "./slaughter";

export const BLEED_SECONDS = 90;
export const CONES = 5;

export const STATIONS = ["slaughter", "evisceration", "clean_room"] as const;
export type Station = (typeof STATIONS)[number];

/** Each person at evisceration changes knife after this many birds, and straight after any reject (Harry, 23/12/2026). */
export const KNIFE_EVERY = 5;
/** A full cooling rack. Staff can go past it, or send a rack part full. */
export const RACK_BIRDS = 150;
/** Harry, 31/12/2026. */
export const ROOM_READING_MINUTES = 30;
/** The slaughter-man changes knife after this many birds, and at once after a contaminated bird (Harry, 31/12/2026). */
export const CUT_KNIFE_EVERY = 50;
/** The scald tank is probed at the start and then this often. Outside these limits it is put right before the next dip. */
export const SCALD_MINUTES = 30;
export const SCALD_LOW_C = 52;
export const SCALD_HIGH_C = 54;

export const PARTS = ["Wing", "Leg", "Breast", "Skin", "Giblets", "Other"] as const;
export type Part = (typeof PARTS)[number];
/** Knife changes at evisceration, and by the slaughter-man at the cones. The cause says which. */
export type GutKnifeCause = "five_birds" | "reject" | "early";
export type CutKnifeCause = "fifty_birds" | "contaminated";
export type KnifeCause = GutKnifeCause | CutKnifeCause;
export const CUT_KNIFE_CAUSES = ["fifty_birds", "contaminated"] as const satisfies readonly CutKnifeCause[];
export const isCutKnife = (cause: KnifeCause): cause is CutKnifeCause => cause === "fifty_birds" || cause === "contaminated";
export const KNIFE_CAUSE_TEXT: Record<KnifeCause, string> = {
  five_birds: `after ${KNIFE_EVERY} birds`,
  reject: "after a reject",
  early: "early",
  fifty_birds: `after ${CUT_KNIFE_EVERY} birds`,
  contaminated: "after a contaminated bird, or dropped or blunt",
};

/** Reasons a bird can be rejected for at the cones, and at evisceration. Dead on arrival is counted in the FCI instead. */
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

/** "backup" is only on records from before 31/12/2026. The back-up is now neck dislocation, and slaughter waits for the stunner. */
export type StunnerUnit = "main" | "backup";
export const STUNNER_CHECKS = [
  "Clean and dry, with no damage to the cable or electrodes",
  "The light in the hand held stunner comes on",
  "Dials are at the set time, and the current is 240 mA or more",
  "Back-up is ready: neck dislocation, by someone certified for it",
];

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
export const needsVet = (source: Pick<BirdSource, "ownBirds" | "salmonella" | "healthNotes">) => (!source.ownBirds && source.salmonella === "positive") || source.healthNotes !== null;

/** What the slaughter-man ticks. */
export function fciChecks(source: BirdSource | null): string[] {
  return [
    source && !source.ownBirds ? "Details match the FCI signed by the producer" : "Farm, CPH and bird numbers are correct",
    "Medicine withdrawal periods are finished",
    source && needsVet(source) ? "A vet has seen the FCI and agreed to slaughter" : "No signs of disease in the flock",
    "Latest Campylobacter and water test results checked",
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
    // Asked for another farm's birds only: our own flocks do not meet the criteria for it (Harry, 31/12/2026).
    salmonella: input.ownBirds ? "not_tested" : input.salmonella,
    salmonellaTestedOn: input.ownBirds || input.salmonella === "not_tested" ? null : input.salmonellaTestedOn,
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
    // Evisceration. With parts, only those are rejected and the bird carries on.
    | { type: "done"; reject: { parts: Part[] | null; reason: RejectReason; vet: boolean } | null }
    | { type: "knife"; cause: KnifeCause }
    // Clean room.
    | { type: "racked"; rack: number }
    | { type: "rack_in"; rack: number; birds: number }
    | { type: "room_temp"; temperatureC: number }
    | { type: "chiller_temp"; temperatureC: number }
    | { type: "probe"; temperatureC: number }
    | { type: "scald_temp"; temperatureC: number }
    | { type: "undo"; target: UndoTarget; targetId: string }
  );

/** The taps "Undo last" can take back, and the station each belongs to. */
export const UNDO_STATION = { fill: "slaughter", out: "slaughter", done: "evisceration", racked: "clean_room", rack_in: "clean_room" } as const satisfies Record<string, Station>;
export type UndoTarget = keyof typeof UNDO_STATION;
export const UNDO_TARGETS = Object.keys(UNDO_STATION) as UndoTarget[];

export type Outcome = "complete" | "partial" | "rejected";
export const outcomeOf = (reject: { parts: Part[] | null } | null): Outcome => (!reject ? "complete" : reject.parts ? "partial" : "rejected");

/** One person's work at evisceration. */
export type Gutter = {
  personId: string;
  /** Birds sent on to the clean room, part rejects included. */
  done: number;
  partials: number;
  rejected: number;
  /** Since their last knife change. */
  since: number;
  rejectsSince: number;
  changedAt: string | null;
};

export type Rack = {
  rack: number;
  /** Birds tapped on. */
  birds: number;
  firstAt: string | null;
  /** Once it is in the chiller: when, and the count confirmed then. */
  chilled: { id: string; at: string; birds: number } | null;
};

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
  /** The slaughter-man's knife: birds cut since it was last changed. */
  cutKnife: { since: number; changedAt: string | null };
  /** The latest probe of the scald tank. */
  scald: { temperatureC: number; at: string } | null;
  evisceration: Gutter[];
  recentDone: { id: string; personId: string; at: string; outcome: Outcome }[];
  racks: Rack[];
  recentRacked: { id: string; rack: number }[];
  /** The latest pre-chill room reading. */
  room: { temperatureC: number; at: string } | null;
  chiller: { id: string; readAt: string; temperatureC: number }[];
  /** The latest probe of a bird because of the chiller. */
  probe: { temperatureC: number; at: string } | null;
  /** When the clean room closed the day. */
  closedAt: string | null;
};

const newGutter = (personId: string): Gutter => ({ personId, done: 0, partials: 0, rejected: 0, since: 0, rejectsSince: 0, changedAt: null });
export const gutter = (day: DayState, personId: string): Gutter => day.evisceration.find((g) => g.personId === personId) ?? newGutter(personId);

function withGutter(day: DayState, personId: string, change: (g: Gutter) => Partial<Gutter>): DayState {
  const now = gutter(day, personId);
  return { ...day, evisceration: [...day.evisceration.filter((g) => g !== now), { ...now, ...change(now) }] };
}

/** Adds a bird to someone's counts, or with -1 takes it off. `counts` is false for a bird from before their last knife change. */
function countBird(day: DayState, personId: string, outcome: Outcome, n: 1 | -1, counts: boolean): DayState {
  return withGutter(day, personId, (g) => ({
    done: g.done + (outcome === "rejected" ? 0 : n),
    partials: g.partials + (outcome === "partial" ? n : 0),
    rejected: g.rejected + (outcome === "rejected" ? n : 0),
    since: g.since + (counts ? n : 0),
    rejectsSince: g.rejectsSince + (counts && outcome !== "complete" ? n : 0),
  }));
}

function withRack(day: DayState, rack: number, change: (r: Rack) => Partial<Rack>): DayState {
  const now = day.racks.find((r) => r.rack === rack) ?? { rack, birds: 0, firstAt: null, chilled: null };
  return { ...day, racks: [...day.racks.filter((r) => r !== now), { ...now, ...change(now) }].sort((a, b) => a.rack - b.rack) };
}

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
        return { ...d, startedAt: d.startedAt ?? e.at, cutKnife: { ...d.cutKnife, since: d.cutKnife.since + 1 }, cones: [...d.cones, { fillId: e.id, cone: e.cone, startedAt: e.at }] };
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
      case "done": {
        if (d.recentDone.some((x) => x.id === e.id)) return d;
        const outcome = outcomeOf(e.reject);
        return { ...countBird(d, e.personId, outcome, 1, true), recentDone: [{ id: e.id, personId: e.personId, at: e.at, outcome }, ...d.recentDone] };
      }
      case "knife":
        if (isCutKnife(e.cause)) return { ...d, cutKnife: { since: 0, changedAt: e.at } };
        return withGutter(d, e.personId, () => ({ since: 0, rejectsSince: 0, changedAt: e.at }));
      case "racked": {
        if (d.recentRacked.some((x) => x.id === e.id)) return d;
        return { ...withRack(d, e.rack, (r) => ({ birds: r.birds + 1, firstAt: r.firstAt ?? e.at })), recentRacked: [{ id: e.id, rack: e.rack }, ...d.recentRacked] };
      }
      case "rack_in":
        return withRack(d, e.rack, (r) => ({ chilled: r.chilled ?? { id: e.id, at: e.at, birds: e.birds } }));
      case "room_temp":
        return { ...d, room: { temperatureC: e.temperatureC, at: e.at } };
      case "scald_temp":
        return { ...d, scald: { temperatureC: e.temperatureC, at: e.at } };
      case "chiller_temp":
        if (d.chiller.some((x) => x.id === e.id)) return d;
        return { ...d, chiller: [...d.chiller, { id: e.id, readAt: e.at, temperatureC: e.temperatureC }] };
      case "probe":
        return { ...d, probe: { temperatureC: e.temperatureC, at: e.at } };
      case "undo": {
        if (e.target === "done") {
          const bird = d.recentDone.find((x) => x.id === e.targetId);
          if (!bird) return d;
          const { changedAt } = gutter(d, bird.personId);
          return { ...countBird(d, bird.personId, bird.outcome, -1, !changedAt || bird.at > changedAt), recentDone: d.recentDone.filter((x) => x !== bird) };
        }
        if (e.target === "racked") {
          const bird = d.recentRacked.find((x) => x.id === e.targetId);
          if (!bird) return d;
          return { ...withRack(d, bird.rack, (r) => ({ birds: r.birds - 1, firstAt: r.birds > 1 ? r.firstAt : null })), recentRacked: d.recentRacked.filter((x) => x !== bird) };
        }
        if (e.target === "rack_in") return { ...d, racks: d.racks.map((r) => (r.chilled?.id === e.targetId ? { ...r, chilled: null } : r)) };
        if (e.target === "fill") {
          const fill = d.cones.find((c) => c.fillId === e.targetId);
          if (!fill) return d;
          const { since, changedAt } = d.cutKnife;
          return { ...d, cones: d.cones.filter((c) => c !== fill), cutKnife: { changedAt, since: !changedAt || fill.startedAt > changedAt ? since - 1 : since } };
        }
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

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** Does this person have to change their knife before the next bird? */
export function knifeDue(g: Gutter): Exclude<GutKnifeCause, "early"> | null {
  return g.rejectsSince > 0 ? "reject" : g.since >= KNIFE_EVERY ? "five_birds" : null;
}

/** Birds through each step after the cones. Below zero waiting means more were counted at that step than reached it. */
export function processed(day: DayState) {
  const done = sum(day.evisceration.map((g) => g.done));
  const rejected = sum(day.evisceration.map((g) => g.rejected));
  const racked = sum(day.racks.map((r) => r.chilled?.birds ?? r.birds));
  return {
    done,
    rejected,
    racked,
    chilled: sum(day.racks.map((r) => r.chilled?.birds ?? 0)),
    waitingToGut: day.passed - done - rejected,
    waitingToRack: done - racked,
  };
}

/** The rack being filled: the first with birds on it that is not in the chiller, or a new one. */
export function currentRack(day: Pick<DayState, "racks">): Rack {
  const open = day.racks.find((r) => !r.chilled && r.birds > 0);
  return open ?? { rack: Math.max(0, ...day.racks.filter((r) => r.chilled).map((r) => r.rack)) + 1, birds: 0, firstAt: null, chilled: null };
}

/** When the pre-chill room is next due to be read, while a rack is filling. A time in the past is due now. */
export function roomDueAt(day: DayState): number | null {
  const { firstAt } = currentRack(day);
  if (!firstAt) return null;
  const last = day.room ? new Date(day.room.at).getTime() + ROOM_READING_MINUTES * 60_000 : 0;
  return Math.max(last, new Date(firstAt).getTime());
}

export const scaldOk = (temperatureC: number) => temperatureC >= SCALD_LOW_C && temperatureC <= SCALD_HIGH_C;

/** When the scald tank is next due to be probed, from the FCI until slaughter finishes. Out of its limits, it is due again straight away. */
export function scaldDueAt(day: Pick<DayState, "fci" | "finishedAt" | "scald">): number | null {
  if (!day.fci || day.finishedAt) return null;
  if (!day.scald) return new Date(day.fci.at).getTime();
  return new Date(day.scald.at).getTime() + (scaldOk(day.scald.temperatureC) ? SCALD_MINUTES * 60_000 : 0);
}

/** The chiller: when it is next due to be read, and whether its last reading means a bird must be probed. */
export function chillerNow(day: DayState): { latest: DayState["chiller"][number] | null; dueAt: number | null; probeNeeded: boolean } {
  const { latest, nextDueAt, alertIds } = fridgeStatus(day.chiller);
  const firstIn = day.racks.flatMap((r) => (r.chilled ? [new Date(r.chilled.at).getTime()] : [])).sort((a, b) => a - b)[0] ?? null;
  const reading = day.chiller.find((r) => r.id === latest?.id) ?? null;
  return {
    latest: reading,
    dueAt: firstIn === null ? null : reading ? (nextDueAt?.getTime() ?? null) : firstIn,
    probeNeeded: Boolean(reading && alertIds.includes(reading.id) && (!day.probe || day.probe.at < reading.readAt)),
  };
}

export const tooWarm = (temperatureC: number) => temperatureC > FRIDGE_LIMIT_C;

/** "45 min", "1 h 05 min" */
export function howLong(from: string, now: number): string {
  const m = Math.max(0, Math.floor((now - new Date(from).getTime()) / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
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
  /** iPads left on a station that have not checked in for a while: they may hold taps not yet sent. */
  silent: { name: string; lastSeenAt: string }[];
};
