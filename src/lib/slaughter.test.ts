import { describe, expect, it } from "vitest";
import { formatMinutes, fridgeStatus, isAlertReading, parseTemperature, slaughterSummary } from "./slaughter";

const at = (hhmm: string) => new Date(`2027-04-13T${hhmm}:00Z`);

describe("parseTemperature", () => {
  it("reads one decimal place, negatives and commas", () => {
    expect(parseTemperature("3.4")).toEqual({ celsius: 3.4 });
    expect(parseTemperature("-1")).toEqual({ celsius: -1 });
    expect(parseTemperature("4,9 °C")).toEqual({ celsius: 4.9 });
  });
  it("refuses two decimals, rubbish and impossible readings", () => {
    expect(parseTemperature("3.45")).toHaveProperty("error");
    expect(parseTemperature("warm")).toHaveProperty("error");
    expect(parseTemperature("99")).toHaveProperty("error");
  });
});

describe("fridgeStatus", () => {
  it("cools with a reading due every 60 minutes until below 5 °C", () => {
    expect(fridgeStatus([]).phase).toBe("not_started");
    const s = fridgeStatus([
      { id: "a", readAt: at("10:00"), temperatureC: 14.2 },
      { id: "b", readAt: at("11:00"), temperatureC: 8.1 },
    ]);
    expect(s.phase).toBe("cooling");
    expect(s.nextDueAt).toEqual(at("12:00"));
    expect(s.alertIds).toEqual([]);
  });
  it("then monitors: any later reading at or above 5 °C is an alert", () => {
    const readings = [
      { id: "a", readAt: at("10:00"), temperatureC: 9 },
      { id: "b", readAt: at("11:00"), temperatureC: 4.9 },
      { id: "c", readAt: at("15:00"), temperatureC: 5.0 },
      { id: "d", readAt: at("18:00"), temperatureC: 3.2 },
    ];
    const s = fridgeStatus(readings);
    expect(s.phase).toBe("monitoring");
    expect(s.belowLimitAt).toEqual(at("11:00"));
    expect(s.nextDueAt).toBeNull();
    expect(s.alertIds).toEqual(["c"]);
    expect(isAlertReading(readings.slice(0, 2), readings[2])).toBe(true);
    expect(isAlertReading(readings.slice(0, 1), { id: "x", readAt: at("10:30"), temperatureC: 7 })).toBe(false);
  });
});

describe("slaughterSummary", () => {
  it("counts fit and unfit birds by reason, and times first to last", () => {
    const s = slaughterSummary([
      { slaughteredAt: at("08:00"), fit: true, unfitReason: null },
      { slaughteredAt: at("08:01"), fit: false, unfitReason: "bruising" },
      { slaughteredAt: at("10:05"), fit: true, unfitReason: null },
      { slaughteredAt: at("09:30"), fit: false, unfitReason: "bruising" },
      { slaughteredAt: at("09:31"), fit: false, unfitReason: "ascites" },
    ]);
    expect(s).toMatchObject({ total: 5, fit: 2, unfit: 3, firstAt: at("08:00"), lastAt: at("10:05"), minutes: 125 });
    expect(s.byReason).toEqual([
      { reason: "bruising", count: 2 },
      { reason: "ascites", count: 1 },
    ]);
    expect(formatMinutes(125)).toBe("2 h 05 min");
    expect(formatMinutes(45)).toBe("45 min");
  });
});
