import { describe, expect, it } from "vitest";
import { formatTime } from "./format";
import { isLate, knifeRecord, timeTicks } from "./slaughter-report";

const at = (minute: number) => new Date(Date.UTC(2027, 3, 13, 8, minute));
const birds = (minutes: number[], rejected: number[] = []) => minutes.map((m) => ({ at: at(m), rejected: rejected.includes(m) }));

describe("knife changes", () => {
  it("passes when the knife is changed every 5 birds and after each reject", () => {
    expect(knifeRecord(birds([1, 2, 3, 4, 5, 7, 8, 10], [8]), [at(6), at(9)])).toEqual({ birds: 8, changes: 2, longestRun: 5, missedAfterReject: 0, ok: true });
  });
  it("finds a sixth bird on one knife", () => {
    expect(knifeRecord(birds([1, 2, 3, 4, 5, 6]), [at(7)])).toMatchObject({ longestRun: 6, ok: false });
  });
  it("allows the slaughter-man 50 birds", () => {
    const many = (n: number) => birds(Array.from({ length: n }, (_, i) => i));
    expect(knifeRecord(many(50), [], 50).ok).toBe(true);
    expect(knifeRecord(many(51), [], 50)).toMatchObject({ longestRun: 51, ok: false });
  });
  it("finds a bird done after a reject before the knife was changed", () => {
    expect(knifeRecord(birds([1, 2, 3], [1]), [at(4)])).toMatchObject({ missedAfterReject: 1, longestRun: 3, ok: false });
  });
  it("a reject as the last bird is not a miss", () => {
    expect(knifeRecord(birds([1], [1]), []).ok).toBe(true);
  });
});

describe("time axis", () => {
  const ticks = (from: string, to: string, most?: number) => timeTicks(Date.parse(from), Date.parse(to), most).map((t) => formatTime(new Date(t)));
  it("uses round UK clock times in summer time too", () => {
    expect(ticks("2027-04-13T10:28:00Z", "2027-04-13T15:05:00Z")).toEqual(["12:00", "13:00", "14:00", "15:00", "16:00"]);
    expect(ticks("2027-04-13T10:28:00Z", "2027-04-14T06:00:00Z")).toEqual(["12:00", "16:00", "20:00", "00:00", "04:00"]);
  });
  it("never has more than asked for, however long the time", () => {
    for (const hours of [0.1, 1, 5, 30, 100, 900]) expect(timeTicks(0, hours * 3600_000, 7).length).toBeLessThanOrEqual(7);
  });
});

it("an entry that took over two minutes to arrive was made without signal", () => {
  expect(isLate({ at: "2027-04-13T09:00:00Z", saved: "2027-04-13T09:01:30Z" })).toBe(false);
  expect(isLate({ at: "2027-04-13T09:00:00Z", saved: "2027-04-13T09:20:00Z" })).toBe(true);
});
