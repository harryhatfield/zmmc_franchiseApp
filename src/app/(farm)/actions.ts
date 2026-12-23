"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { isIsoDate } from "@/lib/dates";
import { isGrowOutWeeks } from "@/lib/flock";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import {
  updateFarmProfile,
  updateOwnName,
  getFarm,
  correctMortality,
  updateSeasonPlan,
  createBrood,
  recordMortality,
  createSeason,
  setSeasonStatus,
  splitBrood,
  updateBatch,
  updateBrood,
  updateFarmSettings,
} from "@/server/data";
import { MAX_BATCHES_PER_BROOD, MAX_CHICKS_PER_BROOD } from "@/server/data/broods";
import { MAX_DEATHS_PER_ENTRY } from "@/server/data/mortality";
import { requireFarmUser } from "@/server/session";

const isoDate = (message: string) => z.string({ error: message }).refine(isIsoDate, message);
const optionalIsoDate = (message: string) => isoDate(message).optional();
const wholeNumber = (label: string, min: number, max: number) =>
  z.coerce
    .number({ error: `${label} must be a number.` })
    .int(`${label} must be a whole number.`)
    .min(min, `${label} must be at least ${min}.`)
    .max(max, `${label} must be ${max} or less.`);
const growOutWeeks = z.coerce
  .number({ error: "Choose a slaughter age." })
  .refine(isGrowOutWeeks, "Choose a slaughter age of 9, 10, 11 or 12 weeks.");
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

  const batches: { chicksPlaced: number; growOutWeeks: number }[] = [];
  for (let i = 0; i < parsed.data.batchCount; i++) {
    const row = z
      .object({
        chicks: wholeNumber(`Birds in batch ${i + 1}`, 1, MAX_CHICKS_PER_BROOD),
        weeks: growOutWeeks,
      })
      .safeParse({ chicks: values[`chicks_${i}`], weeks: values[`weeks_${i}`] });
    if (!row.success) return zodError(row.error);
    batches.push({ chicksPlaced: row.data.chicks, growOutWeeks: row.data.weeks });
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
  growOutWeeks,
  notes,
});

export async function updateBatchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = updateBatchSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updateBatch(getDb(), user, parsed.data);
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

// Mortality

const cause = z.enum(["unknown", "predator", "heat", "culled", "other"], { error: "Choose a cause." });
const mortalityFields = {
  date: isoDate("Enter the date the birds died."),
  count: wholeNumber("Number of birds", 0, MAX_DEATHS_PER_ENTRY),
  cause,
  notes: z.string().max(500, "Notes must be 500 characters or less.").optional(),
};

const recordMortalitySchema = z.object({ broodId: z.uuid(), batchId: z.uuid().optional(), ...mortalityFields });

export async function recordMortalityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = recordMortalitySchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await recordMortality(getDb(), user, { ...parsed.data, batchId: parsed.data.batchId ?? null });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: `Saved: ${parsed.data.count} on ${parsed.data.date.split("-").reverse().join("/")}.` };
}

const correctMortalitySchema = z.object({
  entryId: z.uuid(),
  ...mortalityFields,
  reason: z.string({ error: "Give a reason for the correction." }).min(3, "Give a reason for the correction.").max(500),
});

export async function correctMortalityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = correctMortalitySchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await correctMortality(getDb(), user, parsed.data);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Correction saved. The original entry is kept in the record." };
}

// Season plan

const planSchema = z.object({
  seasonId: z.uuid(),
  targetBirds: wholeNumber("Birds aimed for", 1, 200_000),
  mortalityPercent: z.coerce
    .number({ error: "Enter the mortality aim as a percentage." })
    .min(0, "Mortality aim must be from 0% to 50%.")
    .max(50, "Mortality aim must be from 0% to 50%."),
  chicksPerDelivery: wholeNumber("Chicks per delivery", 1, 20_000),
  firstDelivery: isoDate("Enter the date of the first delivery."),
  firstWeeks: z.coerce.number().refine(isGrowOutWeeks, "Choose a slaughter age."),
  secondWeeks: z.coerce.number().refine(isGrowOutWeeks, "Choose a slaughter age."),
  finishBy: z.union([z.literal(""), isoDate("Enter a valid finish date, or leave it empty.")]).optional(),
});

export async function updateSeasonPlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = planSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  const d = parsed.data;
  try {
    await updateSeasonPlan(getDb(), user, {
      seasonId: d.seasonId,
      targetBirds: d.targetBirds,
      mortalityBps: Math.round(d.mortalityPercent * 100),
      chicksPerDelivery: d.chicksPerDelivery,
      firstDelivery: d.firstDelivery,
      growOutWeeks: [d.firstWeeks, d.secondWeeks],
      finishBy: d.finishBy ? d.finishBy : null,
    });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Plan saved." };
}

// Farm details and first sign in

const farmProfileSchema = z.object({
  contactName: z.string({ error: "Enter the contact name." }).max(120),
  contactPhone: z.string({ error: "Enter a phone number." }).max(40),
  contactEmail: z.string({ error: "Enter a contact email." }).max(254),
  addressLine1: z.string({ error: "Enter the address." }).max(200),
  addressLine2: z.string().max(200).optional(),
  town: z.string({ error: "Enter the town." }).max(120),
  postcode: z.string({ error: "Enter the postcode." }).max(10),
  cph: z.string().max(20).optional(),
});

export async function updateFarmProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = farmProfileSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updateFarmProfile(getDb(), user, { ...parsed.data, cph: formData.has("cph") ? (parsed.data.cph ?? null) : undefined });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Farm details saved." };
}

const welcomeSchema = z.object({
  name: z.string({ error: "Enter your name." }).min(2, "Enter your name.").max(120),
});

/** First sign in: the user's name, and for an owner the farm's details. */
export async function completeWelcomeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  if (user.viewingAsZmmc) return { error: "ZMMC staff cannot complete a farmer's first sign in." };
  const fields = formObject(formData);
  const parsedName = welcomeSchema.safeParse(fields);
  if (!parsedName.success) return zodError(parsedName.error);
  const db = getDb();
  try {
    if (user.role === "farm_owner") {
      const parsed = farmProfileSchema.safeParse(fields);
      if (!parsed.success) return zodError(parsed.error);
      await updateFarmProfile(db, user, parsed.data);
    }
    await updateOwnName(db, user, parsedName.data.name);
    await getFarm(db, user, user.farmId);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect("/dashboard");
}
