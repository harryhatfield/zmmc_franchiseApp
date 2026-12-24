import "server-only";
import { createElement } from "react";
import type { Db } from "@/db/connect";
import DeliveryReceipt from "@/emails/DeliveryReceipt";
import { sendEmail } from "@/lib/email/send";
import { formatDateWithDay, formatTime } from "@/lib/format";
import { formatCelsius } from "@/lib/slaughter";
import { getDeliveryReceipt } from "./data";
import type { Actor } from "./permissions";

/** Emails the customer their receipt, when the farm holds an address for them. Never throws: the delivery is already saved. */
export async function emailDeliveryReceipts(db: Db, actor: Actor, checkIds: string[], farmId?: string): Promise<void> {
  for (const id of checkIds) {
    try {
      const r = await getDeliveryReceipt(db, actor, id, farmId);
      if (!r.receiptTo) continue;
      const temperature = (c: number, at: Date) => `${formatCelsius(c)} at ${formatTime(at)}`;
      await sendEmail({
        to: r.receiptTo,
        replyTo: r.farmEmail ?? undefined,
        subject: `Delivery receipt from ${r.farmName}, ${formatDateWithDay(r.check.checkedAt)}`,
        react: createElement(DeliveryReceipt, {
          farmName: r.farmName,
          customer: r.customer,
          deliveredAt: `${formatDateWithDay(r.check.checkedAt)} at ${formatTime(r.check.checkedAt)}`,
          rows: [
            ...(r.batch ? [{ label: "Batch", value: r.batch }] : []),
            ...(r.reference ? [{ label: "Your reference", value: r.reference }] : []),
            { label: "Delivered", value: `${r.item.birds ? `${r.item.birds} ${r.item.birds === 1 ? "bird" : "birds"}, ` : ""}${(r.item.grams / 1000).toFixed(1)} kg` },
            { label: "Birds at loading", value: temperature(r.load.birdTemperatureC, r.load.loadedAt) },
            { label: "Van at delivery", value: temperature(r.check.vanTemperatureC!, r.check.checkedAt) },
            ...(r.check.birdTemperatureC === null ? [] : [{ label: "Birds at delivery", value: temperature(r.check.birdTemperatureC, r.check.checkedAt) }]),
            { label: "Labels and seals", value: "All whole" },
            { label: "Received by", value: r.check.receivedBy! },
            { label: "Driver", value: r.driver },
          ],
        }),
      });
    } catch (error) {
      console.error(error);
    }
  }
}
