import { NextResponse, after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { NOT_DELIVERED_REASONS, type VanEvent } from "@/lib/van";
import { getVanDay, recordVanEvents } from "@/server/data";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/data/errors";
import { emailDeliveryReceipts } from "@/server/delivery-receipt";
import { getFarmPortalUser } from "@/server/session";

const base = { id: z.uuid(), at: z.string().max(40) };
const stop = { ...base, loadId: z.uuid(), orderId: z.uuid() };
const bodySchema = z.object({
  packagingDayId: z.uuid(),
  events: z
    .array(
      z.discriminatedUnion("type", [
        z.object({ ...base, type: z.literal("load"), birdC: z.number(), vanC: z.number(), orderIds: z.array(z.uuid()).max(500) }),
        z.object({ ...stop, type: z.literal("deliver"), vanC: z.number(), birdC: z.number().nullable(), receivedBy: z.string().max(200) }),
        z.object({ ...stop, type: z.literal("hold"), vanC: z.number(), birdC: z.number() }),
        z.object({ ...stop, type: z.literal("bring_back"), reason: z.enum(NOT_DELIVERED_REASONS) }),
      ]),
    )
    .max(200),
});

/** The driver's phone sends its waiting steps and gets the day as it now stands. Sending the same steps again is harmless. */
export async function POST(request: Request) {
  const user = await getFarmPortalUser();
  if (!user) return NextResponse.json({ error: "You have been signed out." }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Those records could not be read." }, { status: 400 });
  try {
    const db = getDb();
    const { packagingDayId, events } = parsed.data;
    const saved = events.length ? await recordVanEvents(db, user, { packagingDayId, events: events as VanEvent[] }) : { stored: [], problems: [], delivered: [] };
    if (saved.delivered.length) after(() => emailDeliveryReceipts(db, user, saved.delivered, user.farmId));
    const day = await getVanDay(db, user, packagingDayId, user.farmId);
    return NextResponse.json({ stored: saved.stored, problems: saved.problems, day }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ValidationError || error instanceof ForbiddenError || error instanceof NotFoundError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ error: "Something went wrong. Nothing on this phone is lost." }, { status: 500 });
  }
}
