import { describe, expect, it } from "vitest";
import { DEFAULT_MORTALITY_ALERT_BPS, batchMortality, isOverMortalityThreshold, mortalityBps } from "./mortality";

describe("mortality alert threshold", () => {
  it("defaults to 7%", () => {
    expect(DEFAULT_MORTALITY_ALERT_BPS).toBe(700);
  });

  it("alerts at 7% of a 600 chick set (42 birds), not below", () => {
    expect(isOverMortalityThreshold(41, 600, 700)).toBe(false);
    expect(isOverMortalityThreshold(42, 600, 700)).toBe(true);
  });

  it("never alerts on an empty batch", () => {
    expect(isOverMortalityThreshold(5, 0, 700)).toBe(false);
  });
});


describe("batchMortality", () => {
  it("shares brooding deaths evenly across the batches", () => {
    const [a, b] = batchMortality(12, [
      { chicksPlaced: 324, ownDeaths: 3 },
      { chicksPlaced: 324, ownDeaths: 0 },
    ]);
    expect(a).toEqual({ broodingShare: 6, ownDeaths: 3, deaths: 9, startingBirds: 330, alive: 321 });
    expect(b).toEqual({ broodingShare: 6, ownDeaths: 0, deaths: 6, startingBirds: 330, alive: 324 });
  });

  it("gives an odd death to the first batch", () => {
    const shares = batchMortality(13, [
      { chicksPlaced: 323, ownDeaths: 0 },
      { chicksPlaced: 324, ownDeaths: 0 },
    ]).map((m) => m.broodingShare);
    expect(shares).toEqual([7, 6]);
  });

  it("handles no batches", () => {
    expect(batchMortality(5, [])).toEqual([]);
  });
});

describe("mortalityBps", () => {
  it("rounds down to whole basis points", () => {
    expect(mortalityBps(12, 660)).toBe(181);
    expect(mortalityBps(1, 0)).toBe(0);
  });
});
