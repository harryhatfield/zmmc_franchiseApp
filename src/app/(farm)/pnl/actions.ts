"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { costCategoryEnum } from "@/db/schema/enums";
import { parsePounds } from "@/lib/pnl";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import { addCost, removeCost, updateCost } from "@/server/data";
import { requireFarmUser } from "@/server/session";

const costSchema = z.object({
  date: z.iso.date({ error: "Enter the date of the cost." }),
  category: z.enum(costCategoryEnum.enumValues, { error: "Choose what the cost was for." }),
  amount: z.string({ error: "Enter the amount, excluding VAT." }).max(20),
  supplier: z.string().max(120, "Keep the supplier to 120 characters.").optional(),
  description: z.string().max(500, "Keep the description to 500 characters.").optional(),
});

function parseCost(formData: FormData) {
  const parsed = costSchema.safeParse(formObject(formData));
  if (!parsed.success) return { error: zodError(parsed.error) };
  const amountPence = parsePounds(parsed.data.amount);
  if (typeof amountPence === "object") return { error: { error: amountPence.error } as ActionState };
  return { cost: { ...parsed.data, amountPence } };
}

/** Add a cost to a season (owner, or ZMMC viewing the farm; checked in the data layer). */
export async function addCostAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const seasonId = z.uuid().safeParse(formData.get("seasonId"));
  if (!seasonId.success) return { error: "Choose a season." };
  const r = parseCost(formData);
  if (r.error) return r.error;
  try {
    await addCost(getDb(), user, { ...r.cost!, farmId: user.farmId, seasonId: seasonId.data });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/pnl");
  return { ok: "Cost added." };
}

export async function updateCostAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const costId = z.uuid().safeParse(formData.get("costId"));
  if (!costId.success) return { error: "Cost not found." };
  const r = parseCost(formData);
  if (r.error) return r.error;
  try {
    await updateCost(getDb(), user, costId.data, r.cost!);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/pnl");
  redirect("/pnl?done=saved#costs");
}

export async function removeCostAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const costId = z.uuid().safeParse(formData.get("costId"));
  if (!costId.success) return { error: "Cost not found." };
  try {
    await removeCost(getDb(), user, costId.data);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/pnl");
  redirect("/pnl?done=removed#costs");
}
