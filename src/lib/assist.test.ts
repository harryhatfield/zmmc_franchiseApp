import { describe, expect, it } from "vitest";
import { type AssistEvent, type BirdSource, type DayState, applyEvents, birdsToGo, checkSource, chillerNow, clock, coneView, currentRack, fciChecks, gutter, howLong, knifeDue, mortalityPercent, processed, roomDueAt, scaldDueAt, wasteClass } from "./assist";

const start = Date.parse("2027-04-13T08:00:00Z");
const at = (seconds: number) => new Date(start + seconds * 1000).toISOString();
const empty: DayState = { id: "d", date: "2027-04-13", finishedAt: null, batch: null, stunner: null, fci: { birdsReceived: 250, deadOnArrival: 2, at: at(-60) }, startedAt: null, cones: [], passed: 0, rejected: 0, recentOut: [], cutKnife: { since: 0, changedAt: null }, scald: null, evisceration: [], recentDone: [], racks: [], recentRacked: [], room: null, chiller: [], probe: null, closedAt: null };
const fill = (id: string, cone: number, s: number): AssistEvent => ({ type: "fill", id, cone, at: at(s), personId: "p" });
const out = (id: string, fillId: string, s: number, reject: { reason: "bruising"; vet: boolean } | null = null): AssistEvent => ({ type: "out", id, fillId, at: at(s), personId: "p", reject });

describe("cone timers", () => {
  const day = applyEvents(empty, [fill("a", 3, 0)]);
  it("never shows ready before 90 whole seconds", () => {
    expect(coneView(day, 3, start)).toMatchObject({ state: "bleeding", seconds: 90 });
    expect(coneView(day, 3, start + 89_999)).toMatchObject({ state: "bleeding", seconds: 1 });
    expect(coneView(day, 3, start + 90_000)).toMatchObject({ state: "ready", seconds: 0 });
    expect(coneView(day, 1, start)).toEqual({ state: "empty" });
  });
  it("counts on from ready", () => expect(coneView(day, 3, start + 100_500)).toMatchObject({ state: "ready", seconds: 10 }));
});

describe("taps waiting on the iPad", () => {
  it("count birds passed, rejected, in cones and still to go", () => {
    const day = applyEvents(empty, [fill("a", 1, 0), fill("b", 2, 5), fill("c", 3, 9), out("x", "a", 95), out("y", "b", 100, { reason: "bruising", vet: false })]);
    expect(day).toMatchObject({ passed: 1, rejected: 1, startedAt: at(0) });
    expect(day.cones.map((c) => c.cone)).toEqual([3]);
    expect(birdsToGo(day)).toBe(245);
  });
  it("undo puts the bird back in its cone with its time still running", () => {
    const events = [fill("a", 1, 0), out("x", "a", 95)];
    const day = applyEvents(empty, [...events, { type: "undo", id: "u", target: "out", targetId: "x", at: at(97), personId: "p" }]);
    expect(day.passed).toBe(0);
    expect(coneView(day, 1, start + 97_000)).toMatchObject({ state: "ready", seconds: 7, fillId: "a" });
    expect(applyEvents(day, [{ type: "undo", id: "v", target: "fill", targetId: "a", at: at(98), personId: "p" }]).cones).toEqual([]);
  });
  it("ignores a tap the server already has", () => {
    const saved = applyEvents(empty, [fill("a", 1, 0)]);
    expect(applyEvents(saved, [fill("a", 1, 0)]).cones).toHaveLength(1);
  });
});

describe("rules", () => {
  it("rejects are class 3 unless diseased or the vet says class 2", () => {
    expect(wasteClass("bruising", false)).toBe(3);
    expect(wasteClass("bruising", true)).toBe(2);
    expect(wasteClass("abscess_infection", false)).toBe(2);
  });
  it("mortality is birds set that did not arrive", () => {
    expect(mortalityPercent(270, 250).toFixed(1)).toBe("7.4");
    expect(mortalityPercent(270, 280)).toBe(0);
  });
  it("shows minutes and seconds", () => expect(clock(65)).toBe("1:05"));
});

describe("FCI typed in for other birds", () => {
  const ok: BirdSource = {
    ownBirds: false, farmName: " Hill  Farm ", cph: "123456789", address: "1 Lane, RG1 1AA", producerName: "Pat", producerPhone: "01234 567890", vetPractice: "Town Vets",
    batchRef: "House 2", breed: "Ross 308", ageWeeks: 9, birdsSet: null, medicines: null, withdrawalEnded: "2020-01-01", salmonella: "negative", salmonellaTestedOn: "2027-04-01", healthNotes: null,
  };
  const check = (change: Partial<BirdSource>) => checkSource({ ...ok, ...change }, "2027-04-13");
  it("tidies what was typed", () => expect(check({})).toMatchObject({ source: { farmName: "Hill Farm", cph: "12/345/6789", withdrawalEnded: null } }));
  it("needs the other farm's details, but not for the farm's own birds", () => {
    for (const field of ["farmName", "cph", "address", "producerName", "producerPhone", "vetPractice"] as const) {
      expect(check({ [field]: "" })).toMatchObject({ field });
      expect(check({ [field]: "", ownBirds: true })).toHaveProperty("source");
    }
  });
  it("asks for a salmonella test for another farm's birds only", () => {
    expect(check({ salmonellaTestedOn: null })).toMatchObject({ field: "salmonellaTestedOn" });
    expect(check({ ownBirds: true, salmonella: "positive" })).toMatchObject({ source: { salmonella: "not_tested", salmonellaTestedOn: null } });
  });
  it("refuses birds still in a withdrawal period", () => {
    expect(check({ medicines: "Amoxicillin", withdrawalEnded: "2027-04-14" })).toMatchObject({ error: expect.stringMatching(/do not slaughter/) });
    expect(check({ medicines: "Amoxicillin", withdrawalEnded: "2027-04-13" })).toHaveProperty("source");
    expect(check({ medicines: " ", withdrawalEnded: "2027-04-13" })).toMatchObject({ field: "medicines" });
  });
  it("asks for the vet's agreement when the FCI shows disease", () => {
    expect(fciChecks(ok)[2]).toMatch(/No signs/);
    expect(fciChecks({ ...ok, healthNotes: "Lame birds" })[2]).toMatch(/vet/);
    expect(fciChecks({ ...ok, salmonella: "positive" })[2]).toMatch(/vet/);
  });
});

describe("the slaughter-man's knife and the scald tank", () => {
  const knife = (s: number): AssistEvent => ({ type: "knife", id: `k${s}`, at: at(s), personId: "p", cause: "contaminated" });
  const scald = (temperatureC: number, s: number): AssistEvent => ({ type: "scald_temp", id: `t${s}`, temperatureC, at: at(s), personId: "p" });
  it("counts birds cut since the last change, and undo only takes off a bird cut since", () => {
    const day = applyEvents(empty, [fill("a", 1, 0), fill("b", 2, 5), knife(6), fill("c", 3, 9)]);
    expect(day.cutKnife).toEqual({ since: 1, changedAt: at(6) });
    expect(day.evisceration).toEqual([]);
    const undo = (targetId: string): AssistEvent => ({ type: "undo", id: "u", at: at(10), personId: "p", target: "fill", targetId });
    expect(applyEvents(day, [undo("c")]).cutKnife.since).toBe(0);
    expect(applyEvents(day, [undo("b")]).cutKnife.since).toBe(1);
  });
  it("wants the scald tank probed at the start, every 30 minutes, and again at once if it is out", () => {
    expect(scaldDueAt({ ...empty, fci: null })).toBeNull();
    expect(scaldDueAt(empty)).toBe(start - 60_000);
    for (const ok of [52, 54]) expect(scaldDueAt(applyEvents(empty, [scald(ok, 10)]))).toBe(start + 1_810_000);
    for (const bad of [51.9, 54.1]) expect(scaldDueAt(applyEvents(empty, [scald(bad, 10)]))).toBe(start + 10_000);
    expect(scaldDueAt({ ...empty, finishedAt: at(5) })).toBeNull();
  });
});

describe("evisceration", () => {
  const done = (id: string, s: number, reject: "whole" | "part" | null = null, personId = "p"): AssistEvent => ({ type: "done", id, at: at(s), personId, reject: reject ? { parts: reject === "part" ? ["Leg"] : null, reason: "bruising", vet: false } : null });
  const knife = (s: number, personId = "p"): AssistEvent => ({ type: "knife", id: `k${s}`, at: at(s), personId, cause: "five_birds" });
  const undo = (targetId: string, s: number): AssistEvent => ({ type: "undo", id: `u${s}`, at: at(s), personId: "p", target: "done", targetId });
  const five = [1, 2, 3, 4, 5].map((n) => done(`b${n}`, n));

  it("asks for a knife change at five birds, for that person only", () => {
    expect(knifeDue(gutter(applyEvents(empty, five.slice(0, 4)), "p"))).toBeNull();
    const day = applyEvents(empty, [...five, done("x", 6, null, "q")]);
    expect(knifeDue(gutter(day, "p"))).toBe("five_birds");
    expect(knifeDue(gutter(day, "q"))).toBeNull();
    expect(knifeDue(gutter(applyEvents(day, [knife(7)]), "p"))).toBeNull();
  });
  it("asks straight after a whole or part reject, and the count starts again", () => {
    for (const kind of ["whole", "part"] as const) {
      const day = applyEvents(empty, [done("a", 1), done("b", 2, kind)]);
      expect(knifeDue(gutter(day, "p"))).toBe("reject");
      expect(gutter(applyEvents(day, [knife(3)]), "p")).toMatchObject({ since: 0, changedAt: at(3) });
    }
  });
  it("undo takes the bird off and lifts the alert, without touching the count after a change", () => {
    const day = applyEvents(empty, [...five, undo("b5", 6)]);
    expect(gutter(day, "p")).toMatchObject({ done: 4, since: 4 });
    const changed = applyEvents(empty, [...five, knife(6), done("c", 7), undo("b5", 8)]);
    expect(gutter(changed, "p")).toMatchObject({ done: 5, since: 1 });
  });
  it("a part reject carries on to the clean room, a whole one does not", () => {
    const day = applyEvents({ ...empty, passed: 5 }, [done("a", 1), done("b", 2, "part"), done("c", 3, "whole")]);
    expect(processed(day)).toMatchObject({ done: 2, rejected: 1, waitingToGut: 2, waitingToRack: 2 });
  });
});

describe("clean room", () => {
  const on = (id: string, rack: number, s: number): AssistEvent => ({ type: "racked", id, rack, at: at(s), personId: "p" });
  const into = (id: string, rack: number, birds: number, s: number): AssistEvent => ({ type: "rack_in", id, rack, birds, at: at(s), personId: "p" });
  const temp = (type: "room_temp" | "chiller_temp" | "probe", temperatureC: number, s: number): AssistEvent => ({ type, id: `${type}${s}`, temperatureC, at: at(s), personId: "p" });

  it("starts the next rack once one is in the chiller, and counts what was confirmed", () => {
    const day = applyEvents(empty, [on("a", 1, 0), on("b", 1, 5), into("r", 1, 3, 10)]);
    expect(currentRack(day)).toMatchObject({ rack: 2, birds: 0 });
    expect(processed(day)).toMatchObject({ racked: 3, chilled: 3 });
    const back = applyEvents(day, [{ type: "undo", id: "u", at: at(12), personId: "p", target: "rack_in", targetId: "r" }]);
    expect(currentRack(back)).toMatchObject({ rack: 1, birds: 2, firstAt: at(0) });
  });
  it("wants the pre-chill room read every 30 minutes while a rack fills", () => {
    expect(roomDueAt(empty)).toBeNull();
    const day = applyEvents(empty, [on("a", 1, 60)]);
    expect(roomDueAt(day)).toBe(start + 60_000);
    expect(roomDueAt(applyEvents(day, [temp("room_temp", 12.4, 100)]))).toBe(start + 1_900_000);
    expect(roomDueAt(applyEvents(day, [into("r", 1, 1, 200)]))).toBeNull();
  });
  it("wants the chiller read hourly down to 4 °C, then a bird probed if it rises", () => {
    const cooling = applyEvents(empty, [on("a", 1, 0), into("r", 1, 1, 10), temp("chiller_temp", 6, 20)]);
    expect(chillerNow(cooling)).toMatchObject({ dueAt: start + 3_620_000, probeNeeded: false });
    const cold = applyEvents(cooling, [temp("chiller_temp", 4, 100)]);
    expect(chillerNow(cold)).toMatchObject({ dueAt: null, probeNeeded: false });
    const warm = applyEvents(cold, [temp("chiller_temp", 4.1, 200)]);
    expect(chillerNow(warm).probeNeeded).toBe(true);
    expect(chillerNow(applyEvents(warm, [temp("probe", 3.8, 210)])).probeNeeded).toBe(false);
  });
  it("shows how long a rack has been filling", () => expect([howLong(at(0), start + 125_000), howLong(at(0), start + 3_900_000)]).toEqual(["2 min", "1 h 05 min"]));
});
