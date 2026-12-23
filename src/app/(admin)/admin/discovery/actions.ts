"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { render } from "@react-email/render";
import { createElement } from "react";
import { z } from "zod";
import { getDb } from "@/db/client";
import DiscoveryDayEmail from "@/emails/DiscoveryDay";
import { isIsoDate } from "@/lib/dates";
import { type ActionState, formObject, zodError } from "@/server/actions";
import { addDay, clearNdaSent, markNdasSent, updateDay, waitlistRecipients } from "@/server/discovery/admin";
import { BookingError, cancelBooking } from "@/server/discovery/bookings";
import { publicDays } from "@/server/discovery/days";
import { composeWaitlistEmail, sendDiscoveryEmails, sendWaitlistEmails } from "@/server/discovery/emails";
import { requireZmmcUser, type SessionUser } from "@/server/session";

const id = z.uuid();
const actorOf = (user: { userId: string }) => `admin:${user.userId}` as const;

function done(message: string): ActionState {
  revalidatePath("/admin/discovery", "layout");
  return { ok: message };
}

function failed(error: unknown): ActionState {
  if (error instanceof BookingError) return { error: error.message };
  console.error(error);
  return { error: "Something went wrong. Please try again." };
}

/** Cancel a booking for the farmer. They get the cancellation email and the place goes to the waiting list. */
export async function adminCancelBookingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const bookingId = id.safeParse(formData.get("bookingId"));
  if (!bookingId.success) return { error: "Booking not found." };
  if (formData.get("confirm") !== "yes") return { error: "Tick the box to confirm the cancellation." };
  const db = getDb();
  let offered = false;
  try {
    const effects = await cancelBooking(db, bookingId.data, actorOf(user));
    after(() => sendDiscoveryEmails(db, effects));
    offered = effects.some((e) => e.kind === "offered");
  } catch (error) {
    return failed(error);
  }
  // The cancel form disappears once the booking is cancelled, so the notice travels in the URL.
  revalidatePath("/admin/discovery", "layout");
  redirect(`/admin/discovery/${bookingId.data}?done=${offered ? "cancelled-offered" : "cancelled"}`);
}

/** Mark the NDA queue as sent: only the farmers listed on the page, and only if they still qualify. */
export async function markNdasSentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const ids = z.array(id).max(500).safeParse(String(formData.get("ids") ?? "").split(",").filter(Boolean));
  if (!ids.success || !ids.data.length) return { error: "No NDAs to mark." };
  const n = await markNdasSent(getDb(), user, ids.data);
  // The list (and this form) empties once marked, so the notice travels in the URL.
  revalidatePath("/admin/discovery", "layout");
  redirect(`/admin/discovery/nda?marked=${n}`);
}

/** Put one farmer back in the NDA queue. */
export async function clearNdaSentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const bookingId = id.safeParse(formData.get("bookingId"));
  if (!bookingId.success) return { error: "Booking not found." };
  try {
    await clearNdaSent(getDb(), user, bookingId.data);
    return done("Back in the NDA queue.");
  } catch (error) {
    return failed(error);
  }
}

const waitlistSchema = z.object({
  dayId: z.uuid().optional(),
  subject: z.string({ error: "Add a subject." }).min(3, "Add a subject.").max(200, "Keep the subject to 200 characters."),
  body: z.string({ error: "Add a message." }).min(10, "Add a message.").max(5000, "Keep the message under 5,000 characters."),
});

async function waitlistContext(user: SessionUser, dayId?: string) {
  const db = getDb();
  const [recipients, days] = await Promise.all([waitlistRecipients(db, user, dayId), publicDays(db)]);
  const open = days.filter((d) => d.bookable && d.left > 0).map((d) => ({ dayDate: d.dayDate, left: d.left }));
  return { db, recipients, open };
}

export type WaitlistPreview = { error?: string; html?: string; subject?: string; to?: string; names?: string[] };

/** The email as the first farmer on the list would get it, and who it would go to. */
export async function previewWaitlistEmailAction(input: { dayId?: string; subject: string; body: string }): Promise<WaitlistPreview> {
  const user = await requireZmmcUser();
  const parsed = waitlistSchema.safeParse({ ...input, dayId: input.dayId || undefined });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { recipients, open } = await waitlistContext(user, parsed.data.dayId);
  if (!recipients.length) return { names: [] };
  const email = composeWaitlistEmail(parsed.data.subject, parsed.data.body, recipients[0], open);
  return {
    html: await render(createElement(DiscoveryDayEmail, email.props)),
    subject: email.subject,
    to: recipients[0].fullName,
    names: recipients.map((r) => r.fullName),
  };
}

export async function sendWaitlistEmailAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = waitlistSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  if (formData.get("confirm") !== "yes") return { error: "Tick the box to confirm you want to send it." };
  const { db, recipients, open } = await waitlistContext(user, parsed.data.dayId);
  if (!recipients.length) return { error: "Nobody is on that waiting list." };
  const result = await sendWaitlistEmails(db, recipients, parsed.data.subject, parsed.data.body, open, actorOf(user));
  revalidatePath("/admin/discovery", "layout");
  if (result.failed.length) return { error: `Sent to ${result.sent}. Could not send to ${result.failed.join(", ")}. Try them again later.` };
  return { ok: `Sent to ${result.sent} farmer${result.sent === 1 ? "" : "s"}.` };
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 10:00.");
const daySchema = z
  .object({
    dayId: z.uuid(),
    capacity: z.coerce.number({ error: "Enter the number of farms." }).int("Use a whole number.").min(0, "Capacity can't be below 0.").max(200, "Capacity can't be above 200."),
    isOpen: z.enum(["open", "closed"]),
    venue: z.string({ error: "Add the venue." }).min(2, "Add the venue.").max(120),
    what3words: z.string({ error: "Add the what3words address." }).regex(/^\/\/\/[a-z]+\.[a-z]+\.[a-z]+$/, "Use the what3words form ///word.word.word."),
    directions: z.string().max(1000, "Keep directions under 1,000 characters.").optional(),
    startTime: time,
    endTime: time,
  })
  .refine((d) => d.startTime < d.endTime, { message: "The end time must be after the start time." });

export async function updateDayAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = daySchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  const { dayId, isOpen, directions, ...rest } = parsed.data;
  const db = getDb();
  try {
    const effects = await updateDay(db, user, dayId, { ...rest, isOpen: isOpen === "open", directions: directions ?? "" });
    after(() => sendDiscoveryEmails(db, effects));
    const offered = effects.filter((e) => e.kind === "offered").length;
    return done(`Saved.${offered ? ` ${offered} place${offered === 1 ? "" : "s"} offered to the waiting list.` : ""}`);
  } catch (error) {
    return failed(error);
  }
}

export async function addDayAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const dayDate = String(formData.get("dayDate") ?? "");
  if (!isIsoDate(dayDate)) return { error: "Choose a date." };
  try {
    await addDay(getDb(), user, dayDate);
    return done("Date added. It takes bookings straight away.");
  } catch (error) {
    return failed(error);
  }
}
