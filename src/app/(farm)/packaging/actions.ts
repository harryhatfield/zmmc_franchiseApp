"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { isIsoDate } from "@/lib/dates";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import {
  addPlannedOrders,
  createInvoicesForDay,
  createOrder,
  createPackagingDay,
  deleteDraftInvoice,
  removeWeight,
  setOrderStatus,
  updateOrder,
} from "@/server/data";
import { requireFarmUser } from "@/server/session";
import { itemsFrom } from "./order-form";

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
  let added = 0;
  try {
    id = (await createPackagingDay(getDb(), user, parsed.data)).id;
    // Customers' planned orders due this week go straight onto the new day.
    ({ added } = await addPlannedOrders(getDb(), user, id));
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/packaging/${id}${added ? `?planned=${added}` : ""}`);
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

export async function addPlannedOrdersAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const dayId = dayIdSchema.safeParse(formData.get("packagingDayId"));
  if (!dayId.success) return { error: "Packaging day not found." };
  let added: number;
  try {
    ({ added } = await addPlannedOrders(getDb(), user, dayId.data));
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/packaging/${dayId.data}?planned=${added}`);
}
