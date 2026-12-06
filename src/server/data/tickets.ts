import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { tickets } from "@/db/schema";
import { type Actor, canWorkTicketQueue } from "../permissions";
import { NotFoundError } from "./errors";
import { resolveFarmScope } from "./scope";

/** The ZMMC ticket queue across all farms. */
export async function listTicketQueue(db: Db, actor: Actor) {
  if (!canWorkTicketQueue(actor)) {
    // Farm users get their own farm's tickets instead of the network queue.
    return listFarmTickets(db, actor);
  }
  return db.select().from(tickets).orderBy(desc(tickets.createdAt));
}

export async function listFarmTickets(db: Db, actor: Actor, farmId?: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "ticket" });
  return db.select().from(tickets).where(eq(tickets.farmId, scoped)).orderBy(desc(tickets.createdAt));
}

export async function getTicket(db: Db, actor: Actor, ticketId: string, farmId?: string) {
  // ZMMC staff may open any ticket: look up its farm first, then scope (and audit) to it.
  let requestedFarm = farmId;
  if (canWorkTicketQueue(actor) && !requestedFarm) {
    const [row] = await db.select({ farmId: tickets.farmId }).from(tickets).where(eq(tickets.id, ticketId));
    if (!row) throw new NotFoundError("Ticket not found.");
    requestedFarm = row.farmId;
  }
  const scoped = await resolveFarmScope(db, actor, requestedFarm, { entity: "ticket", entityId: ticketId });
  const [ticket] = await db
    .select()
    .from(tickets)
    .where(and(eq(tickets.id, ticketId), eq(tickets.farmId, scoped)));
  // Same answer whether the ticket is missing or belongs to another farm.
  if (!ticket) throw new NotFoundError("Ticket not found.");
  return ticket;
}
