import { and, asc, count, desc, eq, inArray, isNull, max, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { farms, ticketMessages, tickets, users } from "@/db/schema";
import { ACTIVE_TICKET_STATUSES, type TicketCategory, type TicketStatus, type TicketUrgency, statusAfterMessage } from "@/lib/tickets";
import { type Actor, canRaiseTicket, canWorkTicketQueue, isZmmcRole } from "../permissions";
import { ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { resolveFarmScope } from "./scope";

export type Ticket = typeof tickets.$inferSelect;


/** Ticket rows with the names people need in a list. */
function ticketListQuery(db: Db) {
  const lastMessage = db
    .select({ ticketId: ticketMessages.ticketId, at: max(ticketMessages.createdAt).as("last_at"), n: count().as("n") })
    .from(ticketMessages)
    .groupBy(ticketMessages.ticketId)
    .as("last_message");
  return db
    .select({
      ticket: tickets,
      farmName: farms.name,
      raisedByName: sql<string>`coalesce(${users.name}, ${users.email})`,
      // A second join on users breaks Drizzle's row types, so the assignee comes from a subquery.
      assigneeName: sql<string | null>`(select coalesce(a.name, a.email) from users a where a.id = ${tickets.assignedTo})`,
      replies: sql<number>`coalesce(${lastMessage.n}, 0)::int`,
      lastActivity: sql<string>`greatest(${tickets.updatedAt}, coalesce(${lastMessage.at}, ${tickets.createdAt}))`,
    })
    .from(tickets)
    .innerJoin(farms, eq(farms.id, tickets.farmId))
    .innerJoin(users, eq(users.id, tickets.raisedBy))
    .leftJoin(lastMessage, eq(lastMessage.ticketId, tickets.id));
}

/** Closed tickets last, then (for the queue) urgent first, then most recent activity. */
const closedLast = sql`case when ${tickets.status} = 'closed' then 1 else 0 end`;
const urgentFirst = sql`case ${tickets.urgency} when 'urgent' then 0 when 'normal' then 1 else 2 end`;
const recentFirst = desc(tickets.updatedAt);

export type QueueFilter = {
  /** "active" (open, in progress, waiting on farm), "all", or one status. */
  status?: "active" | "all" | TicketStatus;
  farmId?: string;
  /** A user id, or "none" for unassigned. */
  assignedTo?: string;
};

/** The ZMMC ticket queue across all farms. Farm users get their own farm's tickets. */
export async function listTicketQueue(db: Db, actor: Actor, filter: QueueFilter = {}) {
  if (!canWorkTicketQueue(actor)) return listFarmTickets(db, actor);
  const conditions = [];
  const status = filter.status ?? "active";
  if (status === "active") conditions.push(inArray(tickets.status, [...ACTIVE_TICKET_STATUSES]));
  else if (status !== "all") conditions.push(eq(tickets.status, status));
  if (filter.farmId) conditions.push(eq(tickets.farmId, filter.farmId));
  if (filter.assignedTo === "none") conditions.push(isNull(tickets.assignedTo));
  else if (filter.assignedTo) conditions.push(eq(tickets.assignedTo, filter.assignedTo));
  return ticketListQuery(db)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(closedLast, urgentFirst, recentFirst);
}

/** One farm's tickets: open ones first, then most recent activity. */
export async function listFarmTickets(db: Db, actor: Actor, farmId?: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "ticket" });
  return ticketListQuery(db).where(eq(tickets.farmId, scoped)).orderBy(closedLast, recentFirst);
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

/**
 * A ticket with its farm, the people involved and the conversation, oldest message first.
 * Pass `farmId` to insist on one farm (the farmer portal, including ZMMC viewing as a farm).
 */
export async function getTicketThread(db: Db, actor: Actor, ticketId: string, farmId?: string) {
  const ticket = await getTicket(db, actor, ticketId, farmId);
  const [row] = await ticketListQuery(db).where(eq(tickets.id, ticket.id));
  const messages = await db
    .select({
      id: ticketMessages.id,
      body: ticketMessages.body,
      createdAt: ticketMessages.createdAt,
      authorName: sql<string>`coalesce(${users.name}, ${users.email})`,
      authorRole: users.role,
    })
    .from(ticketMessages)
    .innerJoin(users, eq(users.id, ticketMessages.authorId))
    .where(eq(ticketMessages.ticketId, ticket.id))
    .orderBy(asc(ticketMessages.createdAt));
  return { ...row, messages };
}

function cleanBody(value: string, label: string, max: number) {
  const text = value.trim();
  if (!text) throw new ValidationError(`Enter ${label}.`);
  if (text.length > max) throw new ValidationError(`That is too long: ${max.toLocaleString("en-GB")} characters at most.`);
  return text;
}

export type CreateTicketInput = { category: TicketCategory; urgency: TicketUrgency; title: string; description: string };

/** Raise a ticket for the actor's farm. Farm users only. */
export async function createTicket(db: Db, actor: Actor, input: CreateTicketInput): Promise<Ticket> {
  const farmId = await resolveFarmScope(db, actor, undefined, { entity: "ticket", action: "farm_data.create" });
  if (!canRaiseTicket(actor, farmId)) throw new ForbiddenError("Only farm users can raise tickets.");
  const [ticket] = await db
    .insert(tickets)
    .values({
      farmId,
      raisedBy: actor.userId,
      createdBy: actor.userId,
      category: input.category,
      urgency: input.urgency,
      title: cleanBody(input.title, "a short title", 120),
      description: cleanBody(input.description, "what the problem is", 5000),
    })
    .returning();
  return ticket;
}

/** Reply on a ticket: ZMMC staff or a user of the ticket's farm. Moves the status on (see statusAfterMessage). */
export async function addTicketMessage(db: Db, actor: Actor, input: { ticketId: string; body: string }) {
  const ticket = await getTicket(db, actor, input.ticketId);
  const body = cleanBody(input.body, "a message", 5000);
  const fromZmmc = isZmmcRole(actor.role);
  const next = statusAfterMessage(ticket.status, fromZmmc, ticket.assignedTo !== null);
  const [message] = await db
    .insert(ticketMessages)
    .values({ farmId: ticket.farmId, ticketId: ticket.id, authorId: actor.userId, createdBy: actor.userId, body })
    .returning();
  // A ZMMC reply to an unassigned ticket assigns it to the person replying.
  const assignedTo = fromZmmc && !ticket.assignedTo ? actor.userId : ticket.assignedTo;
  const [updated] = await db
    .update(tickets)
    .set({ status: next, assignedTo, updatedAt: new Date() })
    .where(eq(tickets.id, ticket.id))
    .returning();
  return { ticket: updated, message, previousStatus: ticket.status };
}

/**
 * Change a ticket's status or assignee. ZMMC staff: any status, assign to a ZMMC user
 * (or nobody). Farm users: only close their own farm's ticket.
 */
export async function updateTicket(
  db: Db,
  actor: Actor,
  input: { ticketId: string; status?: TicketStatus; assignedTo?: string | null },
): Promise<Ticket> {
  const ticket = await getTicket(db, actor, input.ticketId);
  const changes: Partial<Ticket> = { updatedAt: new Date() };
  if (canWorkTicketQueue(actor)) {
    if (input.status) changes.status = input.status;
    if (input.assignedTo !== undefined) {
      if (input.assignedTo !== null) {
        const [person] = await db
          .select({ role: users.role, disabledAt: users.disabledAt })
          .from(users)
          .where(eq(users.id, input.assignedTo));
        if (!person || !isZmmcRole(person.role) || person.disabledAt) throw new ValidationError("Tickets can only be assigned to ZMMC staff.");
      }
      changes.assignedTo = input.assignedTo;
    }
  } else {
    if (input.assignedTo !== undefined || (input.status && input.status !== "closed")) {
      throw new ForbiddenError("Only ZMMC can change this.");
    }
    if (input.status) changes.status = "closed";
  }
  const [updated] = await db.update(tickets).set(changes).where(eq(tickets.id, ticket.id)).returning();
  return updated;
}

/** ZMMC staff a ticket can be assigned to. */
export async function listZmmcStaff(db: Db, actor: Actor) {
  if (!canWorkTicketQueue(actor)) throw new ForbiddenError();
  return db
    .select({ id: users.id, name: sql<string>`coalesce(${users.name}, ${users.email})`, role: users.role })
    .from(users)
    .where(and(inArray(users.role, ["zmmc_admin", "zmmc_ops"]), isNull(users.disabledAt)))
    .orderBy(asc(users.name));
}

/** Who to email about new tickets: ZMMC ops (admins if there is no ops user); admins as well for urgent ones. */
export async function ticketNotificationRecipients(db: Db, urgency: TicketUrgency): Promise<string[]> {
  const staff = await db
    .select({ email: users.email, role: users.role })
    .from(users)
    .where(and(inArray(users.role, ["zmmc_admin", "zmmc_ops"]), isNull(users.disabledAt)));
  const ops = staff.filter((s) => s.role === "zmmc_ops").map((s) => s.email);
  const admins = staff.filter((s) => s.role === "zmmc_admin").map((s) => s.email);
  if (ops.length === 0) return admins;
  return urgency === "urgent" ? [...new Set([...ops, ...admins])] : ops;
}

/** The email of whoever raised the ticket, if their account is still active. */
export async function ticketRaiserEmail(db: Db, ticket: Ticket): Promise<string | null> {
  const [row] = await db.select({ email: users.email, disabledAt: users.disabledAt }).from(users).where(eq(users.id, ticket.raisedBy));
  return row && !row.disabledAt ? row.email : null;
}

/** The email of the ticket's assignee, if any. */
export async function ticketAssigneeEmail(db: Db, ticket: Ticket): Promise<string | null> {
  if (!ticket.assignedTo) return null;
  const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, ticket.assignedTo));
  return row?.email ?? null;
}

/** Active tickets per farm, for the admin directory. */
export async function activeTicketCounts(db: Db, actor: Actor): Promise<Map<string, number>> {
  if (!canWorkTicketQueue(actor)) throw new ForbiddenError();
  const rows = await db
    .select({ farmId: tickets.farmId, n: count() })
    .from(tickets)
    .where(inArray(tickets.status, [...ACTIVE_TICKET_STATUSES]))
    .groupBy(tickets.farmId);
  return new Map(rows.map((r) => [r.farmId, Number(r.n)]));
}
