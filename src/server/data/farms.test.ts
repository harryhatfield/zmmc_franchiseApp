import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { auditLog, farms, users } from "@/db/schema";
import { isFarmProfileComplete, missingFarmProfile, normalisePostcode } from "@/lib/farm-profile";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  addFarmUser,
  createFarm,
  createSeason,
  getFarmWithUsers,
  listFarmDirectory,
  listSeasons,
  setFarmStatus,
  updateFarmProfile,
} from ".";

let db: Db;
let close: () => Promise<void>;
let admin: Actor;
let ops: Actor;

const profile = {
  contactName: "Sam Field",
  contactPhone: "01234 567890",
  contactEmail: "sam@example.com",
  addressLine1: "Home Farm",
  town: "Hungerford",
  postcode: "rg170ab",
};

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, o] = await db
    .insert(users)
    .values([
      { email: "admin@example.com", role: "zmmc_admin" },
      { email: "ops@example.com", role: "zmmc_ops" },
    ])
    .returning();
  admin = { userId: a.id, role: "zmmc_admin", farmId: null };
  ops = { userId: o.id, role: "zmmc_ops", farmId: null };
});

afterAll(async () => {
  await close();
});

describe("farm profile helpers", () => {
  it("lists missing required details and tidies postcodes", () => {
    const empty = { contactName: null, contactPhone: " ", contactEmail: "a@b.co", addressLine1: null, town: null, postcode: null };
    expect(missingFarmProfile(empty)).toEqual(["Contact name", "Phone number", "Address", "Town", "Postcode"]);
    expect(isFarmProfileComplete({ ...profile, contactEmail: "x@y.z" })).toBe(true);
    expect(normalisePostcode("rg170ab")).toBe("RG17 0AB");
    expect(normalisePostcode("SW1A 1AA")).toBe("SW1A 1AA");
    expect(normalisePostcode("hello")).toBeNull();
  });
});

describe("adding a farm", () => {
  it("creates the farm and its owner in one go; the owner's email is the contact email", async () => {
    const { farm, ownerEmail } = await createFarm(db, admin, { name: " New Farm ", ownerEmail: " Owner@New.Example " });
    expect(farm).toMatchObject({ name: "New Farm", status: "onboarding", contactEmail: "owner@new.example", createdBy: admin.userId });
    expect(ownerEmail).toBe("owner@new.example");
    const [owner] = await db.select().from(users).where(eq(users.email, "owner@new.example"));
    expect(owner).toMatchObject({ role: "farm_owner", farmId: farm.id, name: null });
  });

  it("refuses a duplicate email, and ops cannot add farms", async () => {
    await expect(createFarm(db, admin, { name: "Dup", ownerEmail: "owner@new.example" })).rejects.toThrow(/already has an account/);
    await expect(createFarm(db, ops, { name: "X", ownerEmail: "x@example.com" })).rejects.toBeInstanceOf(ForbiddenError);
    const dup = await db.select().from(farms).where(eq(farms.name, "Dup"));
    expect(dup).toHaveLength(0);
  });

  it("directory shows owners and missing details; ops can see it, farm users cannot", async () => {
    const dir = await listFarmDirectory(db, ops);
    const entry = dir.find((f) => f.name === "New Farm")!;
    expect(entry.owners.map((o) => o.email)).toEqual(["owner@new.example"]);
    expect(entry.profileMissing).toContain("Phone number");
    const [owner] = await db.select().from(users).where(eq(users.email, "owner@new.example"));
    await expect(listFarmDirectory(db, { userId: owner.id, role: "farm_owner", farmId: owner.farmId })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("farm details and people", () => {
  it("the owner fills in the details; required ones are enforced", async () => {
    const [owner] = await db.select().from(users).where(eq(users.email, "owner@new.example"));
    const actor: Actor = { userId: owner.id, role: "farm_owner", farmId: owner.farmId };
    await expect(updateFarmProfile(db, actor, { ...profile, town: "" })).rejects.toThrow(/town/);
    await expect(updateFarmProfile(db, actor, { ...profile, postcode: "nope" })).rejects.toThrow(/postcode/);
    const farm = await updateFarmProfile(db, actor, profile);
    expect(farm).toMatchObject({ postcode: "RG17 0AB", town: "Hungerford" });
    expect(isFarmProfileComplete(farm)).toBe(true);
  });

  it("staff cannot change the details; another farm's owner cannot either", async () => {
    const { farm } = await createFarm(db, admin, { name: "Other", ownerEmail: "other@example.com" });
    const staff = await addFarmUser(db, admin, { farmId: farm.id, email: "staff@example.com", role: "farm_staff" });
    await expect(updateFarmProfile(db, { userId: staff.id, role: "farm_staff", farmId: farm.id }, profile)).rejects.toBeInstanceOf(ForbiddenError);
    const [owner] = await db.select().from(users).where(eq(users.email, "owner@new.example"));
    await expect(
      updateFarmProfile(db, { userId: owner.id, role: "farm_owner", farmId: owner.farmId }, { ...profile, farmId: farm.id }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("admin adds people; ops cannot; farm page lists them", async () => {
    const [f] = await db.select().from(farms).where(eq(farms.name, "Other"));
    await expect(addFarmUser(db, ops, { farmId: f.id, email: "y@example.com", role: "farm_staff" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addFarmUser(db, admin, { farmId: f.id, email: "STAFF@example.com", role: "farm_staff" })).rejects.toThrow(/already has an account/);
    const { users: people } = await getFarmWithUsers(db, ops, f.id);
    expect(people.map((p) => p.email).sort()).toEqual(["other@example.com", "staff@example.com"]);
  });

  it("status is admin only", async () => {
    const [f] = await db.select().from(farms).where(eq(farms.name, "Other"));
    await expect(setFarmStatus(db, ops, { farmId: f.id, status: "active" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await setFarmStatus(db, admin, { farmId: f.id, status: "active" })).status).toBe("active");
  });
});

describe("view as farmer portal", () => {
  it("a ZMMC actor carrying a farm id works like naming the farm, and is audited", async () => {
    const [f] = await db.select().from(farms).where(eq(farms.name, "Other"));
    const viewing: Actor = { ...ops, farmId: f.id };
    const season = await createSeason(db, viewing, { year: 2027, name: "2027", makeCurrent: true });
    expect(season.farmId).toBe(f.id);
    expect((await listSeasons(db, viewing)).map((s) => s.id)).toEqual([season.id]);
    const rows = await db.select().from(auditLog).where(eq(auditLog.actorId, ops.userId));
    expect(rows.some((r) => r.farmId === f.id && r.action === "farm_data.create")).toBe(true);
    await expect(listSeasons(db, ops)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
