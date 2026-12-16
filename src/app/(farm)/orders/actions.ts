"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { isIsoDate } from "@/lib/dates";
import { FREQUENCIES } from "@/lib/standing-orders";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import { createStandingOrder, setStandingOrderStopped, updateStandingOrder } from "@/server/data";
import { requireFarmUser } from "@/server/session";
import { itemsFrom } from "../packaging/order-form";

const planSchema = z.object({
  frequency: z.enum(FREQUENCIES, { error: "Choose how often the order is wanted." }),
  startDate: z.string({ error: "Enter the first week it is wanted." }).refine(isIsoDate, "Enter the first week it is wanted."),
  endDate: z.string().refine(isIsoDate, "Enter the last week as a date, or leave it blank.").optional(),
  reference: z.string().max(60).optional(),
  notes: z.string().max(2000).optional(),
});

export async function createStandingOrderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  const customerId = z.uuid({ error: "Choose a customer." }).safeParse(form.customerId);
  if (!customerId.success) return zodError(customerId.error);
  const parsed = planSchema.safeParse(form);
  if (!parsed.success) return zodError(parsed.error);
  let id: string;
  try {
    const items = await itemsFrom(formData, user.farmId, user);
    if ("error" in items) return { error: items.error };
    id = (await createStandingOrder(getDb(), user, { ...parsed.data, customerId: customerId.data, items: items.items })).id;
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/orders/${id}?saved=new`);
}

export async function updateStandingOrderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  const planId = z.uuid().safeParse(form.standingOrderId);
  if (!planId.success) return { error: "Order not found." };
  const parsed = planSchema.safeParse(form);
  if (!parsed.success) return zodError(parsed.error);
  try {
    const items = await itemsFrom(formData, user.farmId, user);
    if ("error" in items) return { error: items.error };
    await updateStandingOrder(getDb(), user, { ...parsed.data, standingOrderId: planId.data, items: items.items });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Order saved. Orders already on a packaging day are not changed." };
}

export async function setStandingOrderStoppedAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = z.object({ standingOrderId: z.uuid(), stopped: z.enum(["yes", "no"]) }).safeParse(formObject(formData));
  if (!parsed.success) return { error: "Order not found." };
  try {
    await setStandingOrderStopped(getDb(), user, { standingOrderId: parsed.data.standingOrderId, stopped: parsed.data.stopped === "yes" });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/orders/${parsed.data.standingOrderId}?saved=${parsed.data.stopped === "yes" ? "stopped" : "restarted"}`);
}
