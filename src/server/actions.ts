import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { ForbiddenError, NotFoundError, ValidationError } from "./data/errors";

export type ActionState = { error?: string; ok?: string };

/** Turn a data layer error into a message for the form. Anything unexpected is logged and hidden. */
export function actionError(error: unknown): ActionState {
  unstable_rethrow(error);
  if (error instanceof ValidationError || error instanceof ForbiddenError || error instanceof NotFoundError) {
    return { error: error.message };
  }
  console.error(error);
  return { error: "Something went wrong. Please try again, or raise a support ticket if it keeps happening." };
}

/** The first Zod issue as a form message. */
export function zodError(error: z.ZodError): ActionState {
  return { error: error.issues[0]?.message ?? "Please check the form." };
}

/** FormData to a plain object, with empty strings as undefined. */
export function formObject(formData: FormData): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value.trim() === "" ? undefined : value.trim();
  }
  return out;
}
