"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { formatTime } from "@/lib/format";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import { addSlaughterPerson, createDeviceCode, removeSlaughterPerson, revokeDevice } from "@/server/data";
import { requireFarmUser } from "@/server/session";

const PAGE = "/slaughter/assist";

export async function addPersonAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = z.object({ name: z.string({ error: "Enter a name." }).max(40, "Keep the name to 40 letters.") }).safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    const person = await addSlaughterPerson(getDb(), user, { farmId: user.farmId, name: parsed.data.name });
    revalidatePath(PAGE);
    return { ok: `${person.name} added.` };
  } catch (error) {
    return actionError(error);
  }
}

export async function removePersonAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = z.object({ personId: z.uuid() }).safeParse(formObject(formData));
  if (!parsed.success) return { error: "That name could not be found." };
  try {
    await removeSlaughterPerson(getDb(), user, { farmId: user.farmId, personId: parsed.data.personId });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath(PAGE);
  return {};
}

export async function addDeviceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = z.object({ deviceName: z.string({ error: "Give the iPad a name." }).max(40, "Keep the name to 40 letters.") }).safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    const { code, expiresAt } = await createDeviceCode(getDb(), user, { farmId: user.farmId, deviceName: parsed.data.deviceName });
    return { ok: `Type ${code.slice(0, 4)} ${code.slice(4)} into the iPad. The code works once, until ${formatTime(expiresAt)}.` };
  } catch (error) {
    return actionError(error);
  }
}

export async function revokeDeviceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = z.object({ deviceId: z.uuid() }).safeParse(formObject(formData));
  if (!parsed.success) return { error: "That iPad could not be found." };
  try {
    await revokeDevice(getDb(), user, { farmId: user.farmId, deviceId: parsed.data.deviceId });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath(PAGE);
  return {};
}
