import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/connect";
import { rateLimits } from "@/db/schema";
import { createTestDb } from "@/test/db";
import { pruneRateLimits, withinLimit } from "./rate-limit";

vi.mock("server-only", () => ({}));

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await createTestDb()));
afterAll(async () => close());

const limit = { name: "test", max: 3, windowSeconds: 60 };
const t0 = new Date("2027-01-04T10:00:05Z");

describe("rate limits", () => {
  it("allows up to the limit, then refuses, per subject", async () => {
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await withinLimit(db, limit, "a@example.com", t0));
    expect(results).toEqual([true, true, true, false]);
    expect(await withinLimit(db, limit, "b@example.com", t0)).toBe(true);
  });

  it("treats addresses case-insensitively", async () => {
    expect(await withinLimit(db, limit, " A@Example.com ", t0)).toBe(false);
  });

  it("starts again in the next window", async () => {
    expect(await withinLimit(db, limit, "a@example.com", new Date(t0.getTime() + 60_000))).toBe(true);
  });

  it("does not count a missing subject", async () => {
    for (let i = 0; i < 5; i++) expect(await withinLimit(db, limit, null, t0)).toBe(true);
  });

  it("prunes finished windows only", async () => {
    const before = (await db.select().from(rateLimits)).length;
    const removed = await pruneRateLimits(db, new Date(t0.getTime() + 61_000));
    const after = await db.select().from(rateLimits);
    expect(removed).toBeGreaterThan(0);
    expect(after.length).toBe(before - removed);
    expect(after.every((r) => r.expiresAt.getTime() > t0.getTime() + 61_000)).toBe(true);
  });
});
