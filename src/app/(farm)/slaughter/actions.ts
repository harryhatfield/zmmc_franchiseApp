"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { isIsoDate } from "@/lib/dates";
import { UNFIT_REASONS } from "@/lib/slaughter";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import { correctBird, createSlaughterDay, removeSlaughterRecord, setSlaughterFinished } from "@/server/data";
import { requireFarmUser } from "@/server/session";

const daySchema = z.object({
  seasonId: z.uuid({ error: "There is no current season." }),
  date: z.string({ error: "Enter the slaughter date." }).refine(isIsoDate, "Enter the slaughter date."),
  batchId: z.uuid().optional(),
  notes: z.string().max(2000).optional(),
});

export async function createSlaughterDayAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = daySchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  let id: string;
  try {
    id = (await createSlaughterDay(getDb(), user, parsed.data)).id;
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/slaughter/${id}`);
}

/** Called from the slaughter screen (not a form), so it returns a plain result and never redirects. */
export async function removeSlaughterRecordAction(kind: "bird" | "chill" | "reading", id: string, reason: string): Promise<{ ok?: true; error?: string }> {
  const user = await requireFarmUser();
  const parsed = z.object({ kind: z.enum(["bird", "chill", "reading"]), id: z.uuid(), reason: z.string().max(500) }).safeParse({ kind, id, reason });
  if (!parsed.success) return { error: "That record could not be found." };
  try {
    await removeSlaughterRecord(getDb(), user, parsed.data);
  } catch (error) {
    return { error: actionError(error).error };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function correctBirdAction(input: {
  birdId: string;
  fit: boolean;
  unfitReason?: string | null;
  unfitNote?: string | null;
}): Promise<{ id?: string; error?: string }> {
  const user = await requireFarmUser();
  const parsed = z
    .object({ birdId: z.uuid(), fit: z.boolean(), unfitReason: z.enum(UNFIT_REASONS).nullish(), unfitNote: z.string().max(500).nullish() })
    .safeParse(input);
  if (!parsed.success) return { error: "That bird could not be found." };
  try {
    const { id } = await correctBird(getDb(), user, parsed.data);
    revalidatePath("/", "layout");
    return { id };
  } catch (error) {
    return { error: actionError(error).error };
  }
}

export async function setSlaughterFinishedAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  const parsed = z.object({ slaughterDayId: z.uuid(), finished: z.enum(["yes", "no"]) }).safeParse(form);
  if (!parsed.success) return { error: "Slaughter day not found." };
  try {
    await setSlaughterFinished(getDb(), user, {
      slaughterDayId: parsed.data.slaughterDayId,
      finished: parsed.data.finished === "yes",
      markBatchProcessed: form.markBatchProcessed === "on",
    });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/slaughter/${parsed.data.slaughterDayId}?done=${parsed.data.finished === "yes" ? "finished" : "reopened"}`);
}
