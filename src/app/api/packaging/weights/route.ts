import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { recordWeights } from "@/server/data";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/data/errors";
import { getFarmPortalUser } from "@/server/session";

const bodySchema = z.object({
  orderId: z.uuid(),
  entries: z
    .array(z.object({ id: z.uuid(), productId: z.uuid(), weightGrams: z.number().int(), weighedAt: z.string().max(40) }))
    .max(500),
});

/**
 * Weights from the weighing screen. A plain JSON endpoint rather than a server action, so a
 * dropped connection is just a failed request the phone retries (a failed server action can
 * reload the page). Returns the ids stored; sending the same ids again is harmless.
 */
export async function POST(request: Request) {
  const user = await getFarmPortalUser();
  if (!user) return NextResponse.json({ error: "You have been signed out. Sign in again to send these weights." }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Those weights could not be read." }, { status: 400 });
  try {
    const stored = await recordWeights(getDb(), user, parsed.data);
    return NextResponse.json({ stored });
  } catch (error) {
    if (error instanceof ValidationError || error instanceof ForbiddenError || error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return NextResponse.json({ error: "Something went wrong saving the weights." }, { status: 500 });
  }
}
