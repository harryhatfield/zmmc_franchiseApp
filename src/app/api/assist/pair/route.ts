import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { clientIp } from "@/lib/request";
import { assistError, isPractice, setDeviceCookie } from "@/server/assist-device";
import { getAssistState, pairDevice } from "@/server/data";
import { LIMITS, withinLimit } from "@/server/rate-limit";

/** Sets up an iPad from the one-time code the owner reads out. */
export async function POST(request: Request) {
  const parsed = z.object({ code: z.string().max(20) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Type the eight numbers." }, { status: 400 });
  const db = getDb();
  if (!(await withinLimit(db, LIMITS.pairPerIp, clientIp(request.headers)))) {
    return NextResponse.json({ error: "Too many tries. Wait fifteen minutes, then use a new code." }, { status: 429 });
  }
  try {
    const { token, device } = await pairDevice(db, parsed.data.code);
    await setDeviceCookie(token);
    return NextResponse.json({ state: await getAssistState(db, device, { practice: isPractice() }) });
  } catch (error) {
    return assistError(error);
  }
}
