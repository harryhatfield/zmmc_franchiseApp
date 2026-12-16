import { createElement } from "react";
import { NextResponse, after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import FridgeAlert from "@/emails/FridgeAlert";
import { sendEmail } from "@/lib/email/send";
import { env } from "@/lib/env";
import { formatDateWithDay, formatTime } from "@/lib/format";
import { UNFIT_REASONS, formatCelsius } from "@/lib/slaughter";
import { fridgeAlertRecipients, recordSlaughterRecords } from "@/server/data";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/data/errors";
import { getFarmPortalUser } from "@/server/session";

const time = z.string().max(40);
const bodySchema = z.object({
  slaughterDayId: z.uuid(),
  birds: z
    .array(z.object({ id: z.uuid(), slaughteredAt: time, fit: z.boolean(), unfitReason: z.enum(UNFIT_REASONS).nullish(), unfitNote: z.string().max(500).nullish() }))
    .max(1000)
    .optional(),
  chills: z.array(z.object({ id: z.uuid(), birds: z.number().int(), chilledAt: time })).max(200).optional(),
  readings: z.array(z.object({ id: z.uuid(), readAt: time, temperatureC: z.number(), note: z.string().max(500).nullish() })).max(200).optional(),
});

const appUrl = (path: string) => `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}${path}`;

/**
 * Birds, fridge entries and fridge readings from the slaughter screen. A plain JSON endpoint,
 * so a dropped connection is a failed request the phone retries. Returns the ids stored.
 * A reading at or above 5 °C after the fridge has cooled emails the farm owner and ZMMC ops.
 */
export async function POST(request: Request) {
  const user = await getFarmPortalUser();
  if (!user) return NextResponse.json({ error: "You have been signed out. Sign in again to send these records." }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Those records could not be read." }, { status: 400 });
  const db = getDb();
  try {
    const { day, stored, alerts } = await recordSlaughterRecords(db, user, parsed.data);
    if (alerts.length) {
      const notes = new Map((parsed.data.readings ?? []).map((r) => [r.id, r.note?.trim() || null]));
      after(async () => {
        try {
          const { owners, zmmc, farmName } = await fridgeAlertRecipients(db, day.farmId);
          const props = {
            farmName,
            slaughterDate: formatDateWithDay(day.date),
            readings: alerts.map((a) => ({ temperature: formatCelsius(a.temperatureC), time: formatTime(a.readAt), note: notes.get(a.id) ?? null })),
          };
          const subject = `Fridge alert: ${farmName} at ${props.readings.at(-1)?.temperature}`;
          if (owners.length) await sendEmail({ to: owners, subject, react: createElement(FridgeAlert, { ...props, url: appUrl(`/slaughter/${day.id}`) }) });
          if (zmmc.length) await sendEmail({ to: zmmc, subject, react: createElement(FridgeAlert, { ...props, url: appUrl(`/admin/farms/${day.farmId}`) }) });
        } catch (error) {
          console.error(error);
        }
      });
    }
    return NextResponse.json({ stored, alerts: alerts.map((a) => a.id) });
  } catch (error) {
    if (error instanceof ValidationError || error instanceof ForbiddenError || error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return NextResponse.json({ error: "Something went wrong saving the records." }, { status: 500 });
  }
}
