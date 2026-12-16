"use server";

import { createElement } from "react";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import TicketCreated from "@/emails/TicketCreated";
import TicketReply from "@/emails/TicketReply";
import { sendEmail } from "@/lib/email/send";
import { env } from "@/lib/env";
import { TICKET_CATEGORY_LABELS, TICKET_URGENCY_SHORT } from "@/lib/tickets";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import {
  addTicketMessage,
  createTicket,
  getFarm,
  ticketAssigneeEmail,
  ticketNotificationRecipients,
  ticketRaiserEmail,
  updateTicket,
} from "@/server/data";
import { isZmmcRole } from "@/server/permissions";
import { requireFarmUser, requireUser, requireZmmcUser } from "@/server/session";

const appUrl = (path: string) => `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}${path}`;

/** Send after the response, so a slow or failing email never blocks the farmer. */
function sendLater(to: string[], subject: string, react: React.ReactElement) {
  const recipients = [...new Set(to.filter(Boolean))];
  if (recipients.length === 0) return;
  after(async () => {
    try {
      await sendEmail({ to: recipients, subject, react });
    } catch (error) {
      console.error(error);
    }
  });
}

const createSchema = z.object({
  category: z.enum(["equipment", "supply", "systems", "food_safety", "other"], { error: "Choose what it is about." }),
  urgency: z.enum(["low", "normal", "urgent"], { error: "Choose how urgent it is." }),
  title: z.string({ error: "Enter a short title." }).max(120, "Keep the title to 120 characters."),
  description: z.string({ error: "Describe the problem." }).max(5000, "That is too long: 5,000 characters at most."),
});

export async function createTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = createSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  const db = getDb();
  let ticketId: string;
  try {
    const ticket = await createTicket(db, user, parsed.data);
    ticketId = ticket.id;
    const [farm, to] = await Promise.all([getFarm(db, user, user.farmId), ticketNotificationRecipients(db, ticket.urgency)]);
    sendLater(
      to,
      `${ticket.urgency === "urgent" ? "URGENT: " : ""}New ticket from ${farm.name}: ${ticket.title}`,
      createElement(TicketCreated, {
        farmName: farm.name,
        title: ticket.title,
        category: TICKET_CATEGORY_LABELS[ticket.category],
        urgency: TICKET_URGENCY_SHORT[ticket.urgency],
        description: ticket.description,
        url: appUrl(`/admin/tickets/${ticket.id}`),
      }),
    );
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/tickets/${ticketId}?raised=1`);
}

const replySchema = z.object({
  ticketId: z.uuid(),
  body: z.string({ error: "Write a message." }).max(5000, "That is too long: 5,000 characters at most."),
});

/** Reply from either side. ZMMC replies email whoever raised the ticket; farm replies email the assignee (or the queue). */
export async function replyToTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = replySchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  const db = getDb();
  try {
    const { ticket } = await addTicketMessage(db, user, parsed.data);
    const fromZmmc = isZmmcRole(user.role);
    const to = fromZmmc
      ? [await ticketRaiserEmail(db, ticket)]
      : [(await ticketAssigneeEmail(db, ticket)) ?? (await ticketNotificationRecipients(db, ticket.urgency))].flat();
    sendLater(
      to.filter((e): e is string => Boolean(e) && e !== user.email),
      `Reply on: ${ticket.title}`,
      createElement(TicketReply, {
        title: ticket.title,
        authorName: fromZmmc ? `${user.name ?? "ZMMC"} (ZMMC)` : (user.name ?? user.email),
        body: parsed.data.body.trim(),
        url: appUrl(fromZmmc ? `/tickets/${ticket.id}` : `/admin/tickets/${ticket.id}`),
      }),
    );
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Reply sent." };
}

/** A farm user marks their ticket as resolved. */
export async function closeTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const ticketId = z.uuid().safeParse(formData.get("ticketId"));
  if (!ticketId.success) return { error: "Ticket not found." };
  try {
    await updateTicket(getDb(), user, { ticketId: ticketId.data, status: "closed" });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  // The close button goes once the ticket is closed, so say so on the page instead.
  redirect(`/tickets/${ticketId.data}?closed=1`);
}

const manageSchema = z.object({
  ticketId: z.uuid(),
  status: z.enum(["open", "in_progress", "waiting_on_farm", "closed"]),
  assignedTo: z.string().optional(),
});

/** ZMMC: status and assignee. */
export async function manageTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = manageSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updateTicket(getDb(), user, {
      ticketId: parsed.data.ticketId,
      status: parsed.data.status,
      assignedTo: parsed.data.assignedTo && parsed.data.assignedTo !== "none" ? parsed.data.assignedTo : null,
    });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Ticket updated." };
}
