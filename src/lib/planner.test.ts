import { describe, expect, it } from "vitest";
import { type PlanInput, birdsAtSlaughter, mortalityScenarios, planInputError, planSeason } from "./planner";

const base: PlanInput = {
  targetBirds: 10_000,
  mortalityBps: 700,
  chicksPerDelivery: 660,
  firstDelivery: "2027-01-25",
  growOutWeeks: [9, 10],
  finishBy: null,
};

describe("birdsAtSlaughter", () => {
  it("rounds down", () => {
    expect(birdsAtSlaughter(660, 700)).toBe(613);
    expect(birdsAtSlaughter(330, 0)).toBe(330);
  });
});

describe("planSeason: the 2027 plan", () => {
  const plan = planSeason(base);

  it("needs 17 deliveries of 660 at 7% for 10,000 birds", () => {
    expect(plan.birdsPerDelivery).toBe(613);
    expect(plan.birdsPerBatch).toEqual([306, 306]);
    expect(plan.deliveriesNeeded).toBe(17);
    expect(plan.projectedBirds).toBe(10_421);
  });

  it("one batch a week: 34 slaughter weeks from w/c 29 March to w/c 15 November", () => {
    expect(plan.slaughterWeeks).toBe(34);
    expect(plan.firstSlaughterWeek).toBe("2027-03-29");
    expect(plan.lastSlaughterWeek).toBe("2027-11-15");
    expect(plan.lastDelivery).toBe("2027-09-06");
    expect(plan.deliveries[1]).toMatchObject({ number: 2, date: "2027-02-08", slaughterWeeks: ["2027-04-12", "2027-04-19"] });
  });

  it("finishing by early November allows 16 deliveries, and says how many chicks would reach the target", () => {
    const w = planSeason({ ...base, finishBy: "2027-11-05" }).window!;
    expect(w).toMatchObject({ finishByWeek: "2027-11-01", maxDeliveries: 16, lastDeliveryBy: "2027-08-23", fits: false, birdsInWindow: 9_808 });
    expect(w.chicksPerDeliveryNeeded).toBe(673);
    expect(w.mortalityNeededBps).toBe(530);
  });

  it("at 5% mortality 16 deliveries are enough and fit", () => {
    const p = planSeason({ ...base, mortalityBps: 500, finishBy: "2027-11-05" });
    expect(p.deliveriesNeeded).toBe(16);
    expect(p.window!.fits).toBe(true);
  });

  it("11 and 12 weeks push slaughter two weeks later", () => {
    const p = planSeason({ ...base, growOutWeeks: [11, 12] });
    expect(p.firstSlaughterWeek).toBe("2027-04-12");
    expect(p.slaughterWeeks).toBe(34);
  });

  it("caps an unreachable target", () => {
    const p = planSeason({ ...base, targetBirds: 200_000 });
    expect(p.capped).toBe(true);
    expect(p.deliveriesNeeded).toBe(52);
  });
});

describe("mortalityScenarios", () => {
  it("compares the standard rates and marks the aim", () => {
    const rows = mortalityScenarios({ ...base, mortalityBps: 600 });
    expect(rows.map((r) => r.mortalityBps)).toEqual([300, 500, 600, 700, 1000, 1500]);
    expect(rows.find((r) => r.isAim)?.mortalityBps).toBe(600);
    expect(rows.map((r) => r.plan.deliveriesNeeded)).toEqual([16, 16, 17, 17, 17, 18]);
  });
});

describe("planInputError", () => {
  it("accepts the defaults and rejects bad values", () => {
    expect(planInputError(base)).toBeNull();
    expect(planInputError({ ...base, targetBirds: 0 })).toMatch(/Birds aimed for/);
    expect(planInputError({ ...base, mortalityBps: 6000 })).toMatch(/Mortality aim/);
    expect(planInputError({ ...base, growOutWeeks: [10, 9] })).toMatch(/second batch/);
    expect(planInputError({ ...base, growOutWeeks: [8, 9] })).toMatch(/9, 10, 11 or 12/);
    expect(planInputError({ ...base, finishBy: "2026-12-01" })).toMatch(/after the first delivery/);
  });
});
