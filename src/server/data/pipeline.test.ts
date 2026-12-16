import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { customers, farms, users } from "@/db/schema";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  NotFoundError,
  addPipelineNote,
  createCustomer,
  createPipelineContact,
  getPipelineContact,
  listPipeline,
  moveToCustomers,
  pipelineSummary,
  updatePipelineContact,
} from ".";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let admin: Actor;
let farmA: string;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, b] = await db.insert(farms).values([{ name: "Alpha Farm" }, { name: "Bravo Farm" }]).returning();
  farmA = a.id;
  const rows = await db
    .insert(users)
    .values([
      { email: "o@a.example", name: "Olive", role: "farm_owner", farmId: a.id },
      { email: "s@a.example", role: "farm_staff", farmId: a.id },
      { email: "o@b.example", role: "farm_owner", farmId: b.id },
      { email: "admin@zmmc.example", role: "zmmc_admin" },
    ])
    .returning();
  owner = { userId: rows[0].id, role: "farm_owner", farmId: a.id };
  staff = { userId: rows[1].id, role: "farm_staff", farmId: a.id };
  ownerB = { userId: rows[2].id, role: "farm_owner", farmId: b.id };
  admin = { userId: rows[3].id, role: "zmmc_admin", farmId: null };
});

afterAll(async () => {
  await close();
});

describe("sales pipeline", () => {
  let id: string;

  it("the owner adds a contact with a first note", async () => {
    const c = await createPipelineContact(db, owner, {
      name: "The Plough Inn",
      contactName: "Pat",
      email: "pat@plough.example",
      phone: "01635 000000",
      town: "Newbury",
      postcode: "rg14 1aa",
      source: "Farmers' market",
      stage: "contacted",
      nextAction: "Send price list",
      nextActionDate: "2027-01-12",
      note: "Met at the market. Wants 20 birds a week from March.",
    });
    id = c.id;
    expect(c).toMatchObject({ farmId: farmA, stage: "contacted", postcode: "RG14 1AA" });
    const { notes } = await getPipelineContact(db, owner, id);
    expect(notes).toMatchObject([{ body: "Met at the market. Wants 20 birds a week from March.", author: "Olive" }]);
    await expect(createPipelineContact(db, owner, { name: " " })).rejects.toThrow(/Enter/);
    await expect(createPipelineContact(db, owner, { name: "X", email: "nope" })).rejects.toThrow(/email/);
    await expect(createPipelineContact(db, owner, { name: "X", nextActionDate: "12/01/2027" })).rejects.toThrow(/date/);
  });

  it("staff and other farms cannot see it", async () => {
    await expect(listPipeline(db, staff)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getPipelineContact(db, staff, id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getPipelineContact(db, ownerB, id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(addPipelineNote(db, ownerB, { contactId: id, body: "x" })).rejects.toBeInstanceOf(NotFoundError);
    expect(await listPipeline(db, ownerB)).toEqual([]);
    expect((await listPipeline(db, { ...admin, farmId: farmA })).map((r) => r.contact.name)).toEqual(["The Plough Inn"]);
  });

  it("notes add up, newest first; stage and next step change", async () => {
    await addPipelineNote(db, owner, { contactId: id, body: "Sent prices." });
    await expect(addPipelineNote(db, owner, { contactId: id, body: "  " })).rejects.toThrow(/Write/);
    const { contact: was } = await getPipelineContact(db, owner, id);
    const c = await updatePipelineContact(db, owner, { ...was, contactId: id, stage: "interested", nextAction: "Drop off a sample", nextActionDate: "2027-01-05" });
    expect(c.stage).toBe("interested");
    await expect(updatePipelineContact(db, owner, { contactId: id, name: "The Plough Inn", stage: "won" })).rejects.toThrow(/Move to customers/);
    const [row] = await listPipeline(db, owner);
    expect(row.notes).toBe(2);
    const summary = await pipelineSummary(db, owner, { today: "2027-01-05" });
    expect(summary.open).toBe(1);
    expect(summary.due.map((d) => d.name)).toEqual(["The Plough Inn"]);
    expect((await pipelineSummary(db, owner, { today: "2027-01-04" })).due).toEqual([]);
  });

  it("moves to customers with the contact details, once", async () => {
    const { customerId } = await moveToCustomers(db, owner, { contactId: id });
    const [cust] = await db.select().from(customers).where(eq(customers.id, customerId));
    expect(cust).toMatchObject({ name: "The Plough Inn", contactName: "Pat", email: "pat@plough.example", town: "Newbury", postcode: "RG14 1AA", farmId: farmA });
    expect(cust.notes).toMatch(/sales pipeline \(Farmers' market\)/);
    const after = await getPipelineContact(db, owner, id);
    expect(after.contact).toMatchObject({ stage: "won", customerId, nextActionDate: null });
    expect(after.customer?.name).toBe("The Plough Inn");
    await expect(moveToCustomers(db, owner, { contactId: id })).rejects.toThrow(/already a customer/);
    // Stays won when edited.
    expect((await updatePipelineContact(db, owner, { contactId: id, name: "The Plough Inn", stage: "lost" })).stage).toBe("won");
  });

  it("a name already used by a customer is refused, and nothing changes", async () => {
    await createCustomer(db, owner, { name: "Jones Deli" });
    const c = await createPipelineContact(db, owner, { name: "jones deli" });
    await expect(moveToCustomers(db, owner, { contactId: c.id })).rejects.toThrow(/already a customer with that name/);
    expect((await getPipelineContact(db, owner, c.id)).contact).toMatchObject({ stage: "new", customerId: null });
  });
});
