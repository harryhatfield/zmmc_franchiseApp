import "server-only";
import { createElement } from "react";
import type { Db } from "@/db/connect";
import FridgeAlert from "@/emails/FridgeAlert";
import { sendEmail } from "@/lib/email/send";
import { env } from "@/lib/env";
import { formatDateWithDay, formatTime } from "@/lib/format";
import { formatCelsius } from "@/lib/slaughter";
import { type FridgeAlertReading, fridgeAlertRecipients } from "./data";

const appUrl = (path: string) => `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}${path}`;

/** Emails the farm owner and ZMMC ops about readings above the limit after the fridge had cooled. Never throws: the readings are already saved. */
export async function emailFridgeAlert(db: Db, day: { id: string; farmId: string; date: string }, alerts: FridgeAlertReading[], notes?: Map<string, string | null>): Promise<void> {
  try {
    const { owners, zmmc, farmName } = await fridgeAlertRecipients(db, day.farmId);
    const props = {
      farmName,
      slaughterDate: formatDateWithDay(day.date),
      readings: alerts.map((a) => ({ temperature: formatCelsius(a.temperatureC), time: formatTime(a.readAt), note: notes?.get(a.id) ?? null })),
    };
    const subject = `Fridge alert: ${farmName} at ${props.readings.at(-1)?.temperature}`;
    if (owners.length) await sendEmail({ to: owners, subject, react: createElement(FridgeAlert, { ...props, url: appUrl(`/slaughter/${day.id}`) }) });
    if (zmmc.length) await sendEmail({ to: zmmc, subject, react: createElement(FridgeAlert, { ...props, url: appUrl(`/admin/farms/${day.farmId}`) }) });
  } catch (error) {
    console.error(error);
  }
}
