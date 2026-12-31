import { NextResponse, after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { type AssistEvent, PARTS, REJECT_REASONS, UNDO_TARGETS } from "@/lib/assist";
import { assistError, isPractice, notSetUp, requestDevice } from "@/server/assist-device";
import { emailFridgeAlert } from "@/server/fridge-alert";
import { checkIn, getAssistState, recordAssistEvents } from "@/server/data";

const base = { id: z.uuid(), at: z.string().max(40), personId: z.uuid() };
const reason = z.enum(REJECT_REASONS.map((r) => r.value));
const event = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("stunner"), unit: z.enum(["main", "backup"]), ok: z.boolean() }),
  z.object({ ...base, type: z.literal("fci"), birdsReceived: z.number().int(), deadOnArrival: z.number().int() }),
  z.object({ ...base, type: z.literal("fill"), cone: z.number().int() }),
  z.object({
    ...base,
    type: z.literal("out"),
    fillId: z.uuid(),
    reject: z.object({ reason, vet: z.boolean() }).nullable(),
  }),
  z.object({ ...base, type: z.literal("done"), reject: z.object({ parts: z.array(z.enum(PARTS)).max(PARTS.length).nullable(), reason, vet: z.boolean() }).nullable() }),
  z.object({ ...base, type: z.literal("knife"), cause: z.enum(["five_birds", "reject", "early", "fifty_birds", "contaminated"]) }),
  z.object({ ...base, type: z.literal("racked"), rack: z.number().int() }),
  z.object({ ...base, type: z.literal("rack_in"), rack: z.number().int(), birds: z.number().int() }),
  z.object({ ...base, type: z.literal(["room_temp", "chiller_temp", "probe", "scald_temp"]), temperatureC: z.number() }),
  z.object({ ...base, type: z.literal("undo"), target: z.enum(UNDO_TARGETS), targetId: z.uuid() }),
]);
const bodySchema = z.object({
  station: z.string().max(20).nullish(),
  personId: z.uuid().nullish(),
  slaughterDayId: z.uuid().nullish(),
  events: z.array(event).max(200),
});

/** An iPad sends its waiting taps and gets the day as it now stands. Called every few seconds. */
export async function POST(request: Request) {
  try {
    const device = await requestDevice();
    if (!device) return notSetUp();
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Those records could not be read." }, { status: 400 });
    const db = getDb();
    const { slaughterDayId, events, ...at } = parsed.data;
    const saved = slaughterDayId && events.length ? await recordAssistEvents(db, device, { slaughterDayId, events: events as AssistEvent[] }) : null;
    if (saved?.alerts.length) after(() => emailFridgeAlert(db, saved.day, saved.alerts));
    await checkIn(db, device, at);
    return NextResponse.json({ stored: saved?.stored ?? [], problems: saved?.problems ?? [], state: await getAssistState(db, device, { practice: isPractice() }) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return assistError(error);
  }
}
