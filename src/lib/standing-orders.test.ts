import { describe, expect, it } from "vitest";
import { isDueInWeek, isFinished, nextDueWeeks } from "./standing-orders";

describe("planned orders", () => {
  it("weekly: every week from the start week, any day of it", () => {
    const plan = { frequency: "weekly" as const, startDate: "2027-04-14", endDate: null };
    expect(isDueInWeek(plan, "2027-04-12")).toBe(true); // Monday of the start week
    expect(isDueInWeek(plan, "2027-04-11")).toBe(false); // the Sunday before
    expect(isDueInWeek(plan, "2027-06-02")).toBe(true);
  });

  it("every two weeks: the start week, then every other week", () => {
    const plan = { frequency: "fortnightly" as const, startDate: "2027-04-13", endDate: null };
    expect(nextDueWeeks(plan, "2027-04-01", 3)).toEqual(["2027-04-12", "2027-04-26", "2027-05-10"]);
    expect(isDueInWeek(plan, "2027-04-21")).toBe(false);
  });

  it("one-off: only its own week", () => {
    const plan = { frequency: "once" as const, startDate: "2027-05-05", endDate: null };
    expect(nextDueWeeks(plan, "2027-04-01", 5)).toEqual(["2027-05-03"]);
    expect(isFinished(plan, "2027-05-09")).toBe(false);
    expect(isFinished(plan, "2027-05-10")).toBe(true);
  });

  it("an end date or a stop ends it", () => {
    const plan = { frequency: "weekly" as const, startDate: "2027-04-13", endDate: "2027-04-28" };
    expect(nextDueWeeks(plan, "2027-04-01", 10)).toEqual(["2027-04-12", "2027-04-19", "2027-04-26"]);
    expect(isFinished(plan, "2027-05-03")).toBe(true);
    expect(isDueInWeek({ ...plan, endDate: null, stoppedAt: new Date() }, "2027-04-20")).toBe(false);
  });
});
