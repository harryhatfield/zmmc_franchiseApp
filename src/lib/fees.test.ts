import { describe, expect, it } from "vitest";
import { DEFAULT_FEE_RATES, formatBps } from "./fees";

describe("fee rates", () => {
  it("defaults to 6% MSF and 1% Marketing Levy", () => {
    expect(formatBps(DEFAULT_FEE_RATES.msfRateBps)).toBe("6%");
    expect(formatBps(DEFAULT_FEE_RATES.marketingLevyBps)).toBe("1%");
  });

  it("formats fractional rates", () => {
    expect(formatBps(125)).toBe("1.25%");
  });
});
