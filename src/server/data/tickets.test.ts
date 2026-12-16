import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/connect";
import { farms, users } from "@/db/schema";
import { statusAfterMessage } from "@/lib/tickets";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  NotFoundError,
  activeTicketCounts,
  addTicketMessage,
  createTicket,
  getTicketThread,
  listFarmTickets,
  listTicketQueue,
  listZmmcStaff,
  ticketNotificationRecipients,
  updateTicket,
} from ".";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let ops: Actor;
let admin: Actor;
let farmA: string;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a, b] = await db.insert(farms).values([{ name: "Alpha Farm" }, { name: "Bravo Farm" }]).returning();
  farmA = a.id;
  const rows = await db
    .insert(users)
    .values([
      { email: "owner@a.example", name: "Olive Owner", role: "farm_owner", farmId: a.id },
      { email: "staff@a.example", role: "farm_staff", farmId: a.id },
      { email: "owner@b.example", role: "farm_owner", farmId: b.id },
      { email: "ops@zmmc.example", name: "Jack Ops", role: "zmmc_ops" },
      { email: "admin@zmmc.example", name: "Harry Admin", role: "zmmc_admin" },
    ])
    .returning();
  owner = { userId: rows[0].id, role: "farm_owner", farmId: a.id };
  staff = { userId: rows[1].id, role: "farm_staff", farmId: a.id };
  ownerB = { userId: rows[2].id, role: "farm_owner", farmId: b.id };
  ops = { userId: rows[3].id, role: "zmmc_ops", farmId: null };
  admin = { userId: rows[4].id, role: "zmmc_admin", farmId: null };
});

afterAll(async () => {
  await close();
});

describe("statusAfterMessage", () => {
  it("farm replies reopen or hand back; ZMMC replies pick up open tickets", () => {
    expect(statusAfterMessage("closed", false, true)).toBe("open");
    expect(statusAfterMessage("waiting_on_farm", false, true)).toBe("in_progress");
    expect(statusAfterMessage("waiting_on_farm", false, false)).toBe("open");
    expect(statusAfterMessage("open", true, false)).toBe("in_progress");
    expect(statusAfterMessage("waiting_on_farm", true, true)).toBe("waiting_on_farm");
  });
});

describe("tickets", () => {
  let ticketId: string;

  it("staff raise a ticket for their own farm; ZMMC cannot raise one", async () => {
    const t = await createTicket(db, staff, { category: "equipment", urgency: "urgent", title: " Plucker down ", description: "Trips the breaker." });
    ticketId = t.id;
    expect(t).toMatchObject({ farmId: farmA, raisedBy: staff.userId, status: "open", title: "Plucker down" });
    await expect(createTicket(db, { ...ops, farmId: farmA }, { category: "other", urgency: "low", title: "x", description: "y" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createTicket(db, owner, { category: "other", urgency: "low", title: " ", description: "y" })).rejects.toThrow(/short title/);
  });

  it("another farm cannot see it or reply", async () => {
    expect(await listFarmTickets(db, ownerB)).toEqual([]);
    await expect(getTicketThread(db, ownerB, ticketId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(addTicketMessage(db, ownerB, { ticketId, body: "hi" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("ZMMC queue shows it urgent first with names", async () => {
    await createTicket(db, owner, { category: "supply", urgency: "low", title: "More feed", description: "Next week." });
    const queue = await listTicketQueue(db, ops);
    expect(queue.map((r) => r.ticket.title)).toEqual(["Plucker down", "More feed"]);
    expect(queue[0]).toMatchObject({ farmName: "Alpha Farm", raisedByName: "staff@a.example", assigneeName: null, replies: 0 });
    expect((await activeTicketCounts(db, ops)).get(farmA)).toBe(2);
  });

  it("a ZMMC reply marks it in progress and assigns it to the replier; the farm sees the thread", async () => {
    const { ticket } = await addTicketMessage(db, ops, { ticketId, body: "Sending a motor today." });
    expect(ticket).toMatchObject({ status: "in_progress", assignedTo: ops.userId });
    const thread = await getTicketThread(db, owner, ticketId);
    expect(thread.messages.map((m) => [m.authorName, m.authorRole])).toEqual([["Jack Ops", "zmmc_ops"]]);
    expect(thread.assigneeName).toBe("Jack Ops");
  });

  it("ZMMC sets waiting on farm; a farm reply hands it back", async () => {
    await updateTicket(db, ops, { ticketId, status: "waiting_on_farm" });
    const { ticket } = await addTicketMessage(db, staff, { ticketId, body: "Motor fitted, works." });
    expect(ticket.status).toBe("in_progress");
  });

  it("farm users can only close; replying reopens", async () => {
    await expect(updateTicket(db, owner, { ticketId, status: "in_progress" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateTicket(db, owner, { ticketId, assignedTo: null })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await updateTicket(db, owner, { ticketId, status: "closed" })).status).toBe("closed");
    expect((await addTicketMessage(db, owner, { ticketId, body: "It tripped again." })).ticket.status).toBe("open");
  });

  it("assign only to ZMMC staff", async () => {
    await expect(updateTicket(db, admin, { ticketId, assignedTo: owner.userId })).rejects.toThrow(/ZMMC staff/);
    expect((await updateTicket(db, admin, { ticketId, assignedTo: admin.userId })).assignedTo).toBe(admin.userId);
    expect((await listZmmcStaff(db, ops)).map((s) => s.name)).toEqual(["Harry Admin", "Jack Ops"]);
    await expect(listZmmcStaff(db, owner)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("queue filters by status, farm and assignee", async () => {
    expect(await listTicketQueue(db, ops, { status: "closed" })).toEqual([]);
    expect((await listTicketQueue(db, ops, { assignedTo: "none" })).map((r) => r.ticket.title)).toEqual(["More feed"]);
    expect((await listTicketQueue(db, ops, { assignedTo: admin.userId })).map((r) => r.ticket.title)).toEqual(["Plucker down"]);
    expect(await listTicketQueue(db, ops, { farmId: ownerB.farmId! })).toEqual([]);
  });

  it("new ticket emails go to ops, plus admins when urgent", async () => {
    expect(await ticketNotificationRecipients(db, "normal")).toEqual(["ops@zmmc.example"]);
    expect((await ticketNotificationRecipients(db, "urgent")).sort()).toEqual(["admin@zmmc.example", "ops@zmmc.example"]);
  });
});
