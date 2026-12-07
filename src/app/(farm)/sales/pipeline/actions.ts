"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import { addPipelineNote, createPipelineContact, moveToCustomers, updatePipelineContact } from "@/server/data";
import { requireFarmUser } from "@/server/session";

const contactSchema = z.object({
  name: z.string({ error: "Enter their name or business name." }),
  contactName: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  addressLine1: z.string().optional(),
  addressLine2: z.string().optional(),
  town: z.string().optional(),
  postcode: z.string().optional(),
  source: z.string().optional(),
  stage: z.enum(["new", "contacted", "interested", "won", "lost"], { error: "Choose a stage." }),
  nextAction: z.string().optional(),
  nextActionDate: z.string().optional(),
});
const idSchema = z.uuid();

export async function createContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  const parsed = contactSchema.safeParse(form);
  if (!parsed.success) return zodError(parsed.error);
  let id: string;
  try {
    id = (await createPipelineContact(getDb(), user, { ...parsed.data, note: form.note, farmId: user.farmId })).id;
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/sales/pipeline/${id}?added=1`);
}

export async function updateContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  const contactId = idSchema.safeParse(form.contactId);
  const parsed = contactSchema.safeParse(form);
  if (!contactId.success) return { error: "Contact not found." };
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updatePipelineContact(getDb(), user, { ...parsed.data, contactId: contactId.data });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

export async function addNoteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  const contactId = idSchema.safeParse(form.contactId);
  if (!contactId.success) return { error: "Contact not found." };
  try {
    await addPipelineNote(getDb(), user, { contactId: contactId.data, body: form.body ?? "" });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Note added." };
}

export async function moveToCustomersAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const contactId = idSchema.safeParse(formObject(formData).contactId);
  if (!contactId.success) return { error: "Contact not found." };
  let customerId: string;
  try {
    customerId = (await moveToCustomers(getDb(), user, { contactId: contactId.data })).customerId;
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/sales/customers/${customerId}?created=pipeline`);
}
