"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { isIsoDate } from "@/lib/dates";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import {
  type OrderItemInput,
  createInvoicesForDay,
  createOrder,
  createPackagingDay,
  deleteDraftInvoice,
  listProducts,
  removeWeight,
  setOrderStatus,
  updateOrder,
} from "@/server/data";
import { requireFarmUser } from "@/server/session";

const dayIdSchema = z.uuid();

const daySchema = z.object({
  seasonId: z.uuid({ error: "There is no current season." }),
  date: z.string({ error: "Enter the packaging date." }).refine(isIsoDate, "Enter the packaging date."),
  batchId: z.uuid().optional(),
  slaughterDayId: z.uuid().optional(),
  notes: z.string().max(2000).optional(),
});

export async function createPackagingDayAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = daySchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  let id: string;
  try {
    id = (await createPackagingDay(getDb(), user, parsed.data)).id;
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/packaging/${id}`);
}

/** Order lines from the form: birds_<id> for whole birds, extra_<id> (and kg_<id>) for extras. */
async function itemsFrom(formData: FormData, farmId: string, user: Awaited<ReturnType<typeof requireFarmUser>>) {
  const list = await listProducts(getDb(), user, { farmId, includeInactive: true });
  const items: OrderItemInput[] = [];
  for (const p of list) {
    if (p.kind === "extra") {
      if (formData.get(`extra_${p.id}`) !== "on") continue;
      const kg = String(formData.get(`kg_${p.id}`) ?? "").trim().replace(",", ".");
      if (kg && !/^\d{1,4}(\.\d{1,3})?$/.test(kg)) return { error: `Enter the ${p.name.toLowerCase()} wanted in kg, or leave it blank.` };
      items.push({ productId: p.id, requestedGrams: kg ? Math.round(Number(kg) * 1000) : null });
    } else {
      const birds = String(formData.get(`birds_${p.id}`) ?? "").trim();
      if (!birds) continue;
      if (!/^\d{1,5}$/.test(birds)) return { error: `Enter the number of ${p.name.toLowerCase()} birds as a whole number.` };
      items.push({ productId: p.id, requestedBirds: Number(birds) });
    }
  }
  return { items };
}

export async function createOrderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  const dayId = dayIdSchema.safeParse(form.packagingDayId);
  const customerId = z.uuid({ error: "Choose a customer." }).safeParse(form.customerId);
  if (!dayId.success) return { error: "Packaging day not found." };
  if (!customerId.success) return zodError(customerId.error);
  try {
    const parsed = await itemsFrom(formData, user.farmId, user);
    if ("error" in parsed) return { error: parsed.error };
    await createOrder(getDb(), user, { packagingDayId: dayId.data, customerId: customerId.data, reference: form.reference, notes: form.notes, items: parsed.items });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Order added." };
}

export async function updateOrderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  const orderId = z.uuid().safeParse(form.orderId);
  if (!orderId.success) return { error: "Order not found." };
  try {
    const parsed = await itemsFrom(formData, user.farmId, user);
    if ("error" in parsed) return { error: parsed.error };
    await updateOrder(getDb(), user, { orderId: orderId.data, reference: form.reference, notes: form.notes, items: parsed.items });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Order saved." };
}

export async function setOrderStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = z.object({ orderId: z.uuid(), status: z.enum(["ordered", "packed", "cancelled"]) }).safeParse(formObject(formData));
  if (!parsed.success) return { error: "Order not found." };
  let dayId: string;
  try {
    dayId = (await setOrderStatus(getDb(), user, parsed.data)).packagingDayId;
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  // The button goes once the status changes, so the page says what happened.
  redirect(`/packaging/${dayId}/orders/${parsed.data.orderId}?done=${parsed.data.status}`);
}

export async function removeWeightAction(weightId: string, reason: string): Promise<{ ok?: true; error?: string }> {
  const user = await requireFarmUser();
  const parsed = z.object({ weightId: z.uuid(), reason: z.string().max(500) }).safeParse({ weightId, reason });
  if (!parsed.success) return { error: "That weight could not be found." };
  try {
    await removeWeight(getDb(), user, parsed.data);
  } catch (error) {
    return { error: actionError(error).error };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function createInvoicesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const dayId = dayIdSchema.safeParse(formData.get("packagingDayId"));
  if (!dayId.success) return { error: "Packaging day not found." };
  let created: number;
  try {
    ({ created } = await createInvoicesForDay(getDb(), user, dayId.data));
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/packaging/${dayId.data}?invoiced=${created}`);
}

export async function deleteDraftInvoiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const orderId = z.uuid().safeParse(formData.get("orderId"));
  if (!orderId.success) return { error: "Order not found." };
  try {
    await deleteDraftInvoice(getDb(), user, orderId.data);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Invoice removed. The order is back to packed: correct it, then create the invoice again." };
}
