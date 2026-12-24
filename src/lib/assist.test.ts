import { describe, expect, it } from "vitest";
import { type AssistEvent, type BirdSource, type DayState, applyEvents, birdsToGo, checkSource, clock, coneView, fciChecks, mortalityPercent, wasteClass } from "./assist";

const start = Date.parse("2027-04-13T08:00:00Z");
const at = (seconds: number) => new Date(start + seconds * 1000).toISOString();
const empty: DayState = { id: "d", date: "2027-04-13", finishedAt: null, batch: null, stunner: null, fci: { birdsReceived: 250, deadOnArrival: 2, at: at(-60) }, startedAt: null, cones: [], passed: 0, rejected: 0, recentOut: [] };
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
