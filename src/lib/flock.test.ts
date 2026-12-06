import { describe, expect, it } from "vitest";
import { addDays, dayInWeek, daysBetween, isIsoDate, isoWeekday, mondayOf, todayInLondon } from "./dates";
import {
  broodLabel,
  DEFAULT_CHICKS_PER_BATCH,
  DEFAULT_CHICKS_PER_BROOD,
  batchNumber,
  defaultGrowOutWeeks,
  nextBatchNumbers,
  targetSlaughterWeekFor,
  birdsAvailableToSplit,
  broodSplitDueDate,
  broodingDay,
  nextBroodCode,
  slaughterDate,
  splitEvenly,
} from "./flock";

describe("dates", () => {
  it("validates ISO dates", () => {
    expect(isIsoDate("2027-01-25")).toBe(true);
    expect(isIsoDate("2027-02-30")).toBe(false);
    expect(isIsoDate("25/01/2027")).toBe(false);
  });

  it("does date arithmetic across month ends and the clock change", () => {
    expect(addDays("2027-01-25", 14)).toBe("2027-02-08");
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
    expect(daysBetween("2027-01-25", "2027-02-08")).toBe(14);
  });

  it("finds weekdays and Mondays", () => {
    expect(isoWeekday("2027-01-25")).toBe(1); // Monday
    expect(isoWeekday("2027-01-31")).toBe(7); // Sunday
    expect(mondayOf("2027-01-28")).toBe("2027-01-25");
    expect(mondayOf("2027-01-31")).toBe("2027-01-25");
    expect(dayInWeek("2027-01-28", 2)).toBe("2027-01-26");
  });

  it("takes today in Europe/London", () => {
    // 23:30 UTC on 30 June is already 1 July in London (BST).
    expect(todayInLondon(new Date("2027-06-30T23:30:00Z"))).toBe("2027-07-01");
    expect(todayInLondon(new Date("2027-01-15T23:30:00Z"))).toBe("2027-01-15");
  });
});

describe("flock defaults", () => {
  it("uses 300 per batch plus 10%, two batches per brood", () => {
    expect(DEFAULT_CHICKS_PER_BATCH).toBe(330);
    expect(DEFAULT_CHICKS_PER_BROOD).toBe(660);
  });
});

describe("splitEvenly", () => {
  it("splits evenly, larger batches first", () => {
    expect(splitEvenly(660, 2)).toEqual([330, 330]);
    expect(splitEvenly(651, 2)).toEqual([326, 325]);
    expect(splitEvenly(10, 3)).toEqual([4, 3, 3]);
  });

  it("rejects nonsense", () => {
    expect(() => splitEvenly(-1, 2)).toThrow();
    expect(() => splitEvenly(10, 0)).toThrow();
  });
});

describe("brood timing", () => {
  it("is due to split after the brooding days", () => {
    expect(broodSplitDueDate("2027-01-26", 14)).toBe("2027-02-09");
  });

  it("counts arrival as day 1", () => {
    expect(broodingDay("2027-01-26", "2027-01-25")).toBeNull();
    expect(broodingDay("2027-01-26", "2027-01-26")).toBe(1);
    expect(broodingDay("2027-01-26", "2027-02-08")).toBe(14);
  });

  it("puts slaughter on the farm's weekday in the target week", () => {
    expect(slaughterDate("2027-03-22", 2)).toBe("2027-03-23");
    expect(slaughterDate("2027-03-22", 4)).toBe("2027-03-25");
  });

  it("never offers more birds than are alive", () => {
    expect(birdsAvailableToSplit(660, 12)).toBe(648);
    expect(birdsAvailableToSplit(10, 12)).toBe(0);
  });
});

describe("grow-out", () => {
  it("defaults to 9 then 10 weeks, capped at 12", () => {
    expect([0, 1, 2, 3, 4].map(defaultGrowOutWeeks)).toEqual([9, 10, 11, 12, 12]);
  });

  it("targets the week the birds reach that age", () => {
    // Arrived Tue 26/01/2027: 9 weeks is Tue 30/03/2027, week of Mon 29/03.
    expect(targetSlaughterWeekFor("2027-01-26", 9)).toBe("2027-03-29");
    expect(targetSlaughterWeekFor("2027-01-26", 10)).toBe("2027-04-05");
    expect(slaughterDate(targetSlaughterWeekFor("2027-01-26", 9), 2)).toBe("2027-03-30");
  });
});

describe("codes", () => {
  it("numbers broods per season year", () => {
    expect(nextBroodCode(2027, [])).toBe("2027-01");
    expect(nextBroodCode(2027, ["2027-01", "2027-02", "2026-09"])).toBe("2027-03");
  });

  it("numbers batches through the season, then the year", () => {
    expect(batchNumber(1, 2027)).toBe("0127");
    expect(batchNumber(12, 2027)).toBe("1227");
    expect(nextBatchNumbers(2027, [], 2)).toEqual(["0127", "0227"]);
    expect(nextBatchNumbers(2027, ["0127", "0227", "0526"], 2)).toEqual(["0327", "0427"]);
    expect(nextBatchNumbers(2027, ["0927"], 1)).toEqual(["1027"]);
  });
});

describe("broodLabel", () => {
  it("shows the number within the season", () => {
    expect(broodLabel("2027-01")).toBe("Brood 01");
    expect(broodLabel("2027-12")).toBe("Brood 12");
  });
});
