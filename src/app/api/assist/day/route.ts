import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { SALMONELLA } from "@/lib/assist";
import { assistError, isPractice, notSetUp, requestDevice } from "@/server/assist-device";
import { chooseBatch, closeAssistDay, finishAssistDay, getAssistState, setPracticeDayAside, startOtherSlaughter } from "@/server/data";

const text = (max: number) => z.string().max(max);
const source = z.object({
  ownBirds: z.boolean(),
  farmName: text(200),
  cph: text(40).nullable(),
  address: text(400).nullable(),
  producerName: text(200).nullable(),
  producerPhone: text(60).nullable(),
  vetPractice: text(400).nullable(),
  batchRef: text(60),
  breed: text(100),
  ageWeeks: z.number(),
  birdsSet: z.number().nullable(),
  medicines: text(1000).nullable(),
  withdrawalEnded: text(10).nullable(),
  salmonella: z.enum(SALMONELLA.map((s) => s.value)),
  salmonellaTestedOn: text(10).nullable(),
  healthNotes: text(1000).nullable(),
});
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("batch"), batchId: z.uuid() }),
  z.object({ action: z.literal("other"), personId: z.uuid(), source }),
  z.object({ action: z.literal("close"), slaughterDayId: z.uuid(), personId: z.uuid(), note: z.string().max(500).nullish() }),
  z.object({ action: z.literal("finish"), slaughterDayId: z.uuid(), personId: z.uuid(), note: z.string().max(500).nullish() }),
  z.object({ action: z.literal("practise"), slaughterDayId: z.uuid() }),
]);

/** The steps that need a signal: choosing the birds, finishing slaughter, and closing the day. */
export async function POST(request: Request) {
  try {
    const device = await requestDevice();
    if (!device) return notSetUp();
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "That could not be read." }, { status: 400 });
    const db = getDb();
    const body = parsed.data;
    if (body.action === "batch") await chooseBatch(db, device, body.batchId);
    else if (body.action === "other") await startOtherSlaughter(db, device, body);
    else if (body.action === "finish") await finishAssistDay(db, device, body);
    else if (body.action === "close") await closeAssistDay(db, device, body);
    else if (isPractice()) await setPracticeDayAside(db, device, body.slaughterDayId);
    else return NextResponse.json({ error: "Practice days are for staging only." }, { status: 403 });
    return NextResponse.json({ state: await getAssistState(db, device, { practice: isPractice() }) });
  } catch (error) {
    return assistError(error);
  }
}
