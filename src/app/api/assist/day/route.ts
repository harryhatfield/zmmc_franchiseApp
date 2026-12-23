import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { assistError, isPractice, notSetUp, requestDevice } from "@/server/assist-device";
import { chooseBatch, finishAssistDay, getAssistState, setPracticeDayAside } from "@/server/data";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("batch"), batchId: z.uuid() }),
  z.object({ action: z.literal("finish"), slaughterDayId: z.uuid(), personId: z.uuid(), note: z.string().max(500).nullish() }),
  z.object({ action: z.literal("practise"), slaughterDayId: z.uuid() }),
]);

/** The steps that need a signal: choosing the batch, and finishing. */
export async function POST(request: Request) {
  try {
    const device = await requestDevice();
    if (!device) return notSetUp();
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "That could not be read." }, { status: 400 });
    const db = getDb();
    const body = parsed.data;
    if (body.action === "batch") await chooseBatch(db, device, body.batchId);
    else if (body.action === "finish") await finishAssistDay(db, device, body);
    else if (isPractice()) await setPracticeDayAside(db, device, body.slaughterDayId);
    else return NextResponse.json({ error: "Practice days are for staging only." }, { status: 403 });
    return NextResponse.json({ state: await getAssistState(db, device, { practice: isPractice() }) });
  } catch (error) {
    return assistError(error);
  }
}
