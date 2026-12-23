import { describe, expect, it } from "vitest";
import { bookingIdFromManageToken, manageTokenFor } from "./manage-token";

const id = "3f2a9c1e-7b4d-4e8a-9c3f-1a2b3c4d5e6f";
const secret = "s".repeat(32);

describe("manage tokens", () => {
  it("round trips a booking id", () => {
    const token = manageTokenFor(id, secret);
    expect(token).toMatch(/^[A-Za-z0-9_-]{65}$/);
    expect(bookingIdFromManageToken(token, secret)).toBe(id);
  });

  it("is the same link every time, so reminders can rebuild it", () => {
    expect(manageTokenFor(id, secret)).toBe(manageTokenFor(id.toUpperCase(), secret));
  });

  it("refuses a changed signature, a changed id or another secret", () => {
    const token = manageTokenFor(id, secret);
    const flip = (t: string, i: number) => t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1);
    expect(bookingIdFromManageToken(flip(token, 40), secret)).toBeNull();
    expect(bookingIdFromManageToken(flip(token, 3), secret)).toBeNull();
    expect(bookingIdFromManageToken(token, "t".repeat(32))).toBeNull();
  });

  it("refuses anything that is not a token", () => {
    for (const bad of [undefined, "", "abc", "a".repeat(64), "a".repeat(66), `${"a".repeat(64)}!`, 42]) {
      expect(bookingIdFromManageToken(bad, secret)).toBeNull();
    }
    expect(bookingIdFromManageToken(manageTokenFor(id, secret), "")).toBeNull();
  });

  it("does not contain the old style random token shape", () => {
    expect(manageTokenFor(id, secret)).not.toHaveLength(43);
  });
});
