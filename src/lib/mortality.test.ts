import { describe, expect, it } from "vitest";
import { DEFAULT_MORTALITY_ALERT_BPS, isOverMortalityThreshold } from "./mortality";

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
