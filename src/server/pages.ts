import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ForbiddenError, NotFoundError } from "./data/errors";

/** Await a data layer read; missing or forbidden records show the 404 page. */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
    throw error;
  }
}

/** A route id that must be a UUID, or the 404 page. */
export function routeId(value: string): string {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) notFound();
  return parsed.data;
}
