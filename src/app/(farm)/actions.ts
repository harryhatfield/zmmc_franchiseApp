"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { isIsoDate } from "@/lib/dates";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import {
  createBrood,
  createSeason,
  setSeasonStatus,
  splitBrood,
  updateBatch,
  updateBrood,
  updateFarmSettings,
} from "@/server/data";
import { MAX_BATCHES_PER_BROOD, MAX_CHICKS_PER_BROOD } from "@/server/data/broods";
import { requireFarmUser } from "@/server/session";

const isoDate = (message: string) => z.string({ error: message }).refine(isIsoDate, message);
const optionalIsoDate = (message: string) => isoDate(message).optional();
const wholeNumber = (label: string, min: number, max: number) =>
  z.coerce
    .number({ error: `${label} must be a number.` })
    .int(`${label} must be a whole number.`)
    .min(min, `${label} must be at least ${min}.`)
    .max(max, `${label} must be ${max} or less.`);
const breed = z.enum(["hubbard_787", "hubbard_757"], { error: "Choose a breed." });
const notes = z.string().max(2000, "Notes must be 2000 characters or less.").optional();

// Seasons

const createSeasonSchema = z
  .object({
    year: wholeNumber("Year", 2020, 2100),
    name: z.string().max(60, "Name must be 60 characters or less.").optional(),
    startDate: optionalIsoDate("Enter a valid start date."),
    endDate: optionalIsoDate("Enter a valid end date."),
    makeCurrent: z.literal("on").optional(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, "The end date must be after the start date.");

export async function createSeasonAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = createSeasonSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  let seasonId: string;
  try {
    const season = await createSeason(getDb(), user, {
      year: parsed.data.year,
      name: parsed.data.name ?? String(parsed.data.year),
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      makeCurrent: parsed.data.makeCurrent === "on",
    });
    seasonId = season.id;
  } catch (error) {
    return actionError(error);
  }
  redirect(`/seasons/${seasonId}`);
}

const seasonStatusSchema = z.object({
  seasonId: z.uuid(),
  status: z.enum(["active", "closed"]),
});

export async function setSeasonStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = seasonStatusSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await setSeasonStatus(getDb(), user, parsed.data);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: parsed.data.status === "active" ? "This is now the current season." : "The season is closed." };
}

// Broods

const broodFields = {
  breed,
  chicksDelivered: wholeNumber("Chicks delivered", 1, MAX_CHICKS_PER_BROOD),
  arrivalDate: isoDate("Enter the date the chicks arrived."),
  broodingDays: wholeNumber("Brooding days", 1, 42),
  notes,
};

const createBroodSchema = z.object({ seasonId: z.uuid(), ...broodFields });

export async function createBroodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = createBroodSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  let broodId: string;
  try {
    broodId = (await createBrood(getDb(), user, parsed.data)).id;
  } catch (error) {
    return actionError(error);
  }
  redirect(`/broods/${broodId}`);
}

const updateBroodSchema = z.object({ broodId: z.uuid(), ...broodFields });

export async function updateBroodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = updateBroodSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updateBrood(getDb(), user, parsed.data);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath(`/broods/${parsed.data.broodId}`);
  return { ok: "Brood details saved." };
}

const splitSchema = z.object({
  broodId: z.uuid(),
  splitDate: isoDate("Enter the date the birds went out."),
  batchCount: wholeNumber("Number of batches", 1, MAX_BATCHES_PER_BROOD),
});

export async function splitBroodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const values = formObject(formData);
  const parsed = splitSchema.safeParse(values);
  if (!parsed.success) return zodError(parsed.error);

  const batches: { chicksPlaced: number; targetSlaughterWeek: string | null }[] = [];
  for (let i = 0; i < parsed.data.batchCount; i++) {
    const letter = String.fromCharCode(65 + i);
    const row = z
      .object({
        chicks: wholeNumber(`Birds in batch ${letter}`, 1, MAX_CHICKS_PER_BROOD),
        target: optionalIsoDate(`Enter a valid target slaughter date for batch ${letter}.`),
      })
      .safeParse({ chicks: values[`chicks_${i}`], target: values[`target_${i}`] });
    if (!row.success) return zodError(row.error);
    batches.push({ chicksPlaced: row.data.chicks, targetSlaughterWeek: row.data.target ?? null });
  }

  try {
    await splitBrood(getDb(), user, { broodId: parsed.data.broodId, splitDate: parsed.data.splitDate, batches });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/broods/${parsed.data.broodId}`);
}

// Batches

const updateBatchSchema = z.object({
  batchId: z.uuid(),
  stage: z.enum(["pasture", "processed", "closed"], { error: "Choose a stage." }),
  targetSlaughterWeek: optionalIsoDate("Enter a valid target slaughter date."),
  notes,
});

export async function updateBatchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = updateBatchSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updateBatch(getDb(), user, {
      ...parsed.data,
      targetSlaughterWeek: parsed.data.targetSlaughterWeek ?? null,
    });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Batch saved." };
}

// Farm settings

const settingsSchema = z.object({ slaughterWeekday: wholeNumber("Slaughter day", 1, 7) });

export async function updateFarmSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = settingsSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updateFarmSettings(getDb(), user, parsed.data);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Settings saved." };
}
