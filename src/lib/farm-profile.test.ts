import { expect, it } from "vitest";
import { parseCph } from "./farm-profile";

it("tidies a CPH number, and refuses one that is not nine digits", () => {
  expect(parseCph("12/345/6789")).toBe("12/345/6789");
  expect(parseCph("12 345 6789")).toBe("12/345/6789");
  expect(parseCph("123456789")).toBe("12/345/6789");
  expect(parseCph("12/345/678")).toBeNull();
  expect(parseCph("AB/345/6789")).toBeNull();
});
