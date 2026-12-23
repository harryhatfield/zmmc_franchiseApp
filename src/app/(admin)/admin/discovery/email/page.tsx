import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { dateShort } from "@/lib/discovery";
import { WAITLIST_BODY, WAITLIST_SUBJECT, dayTiles } from "@/server/discovery/admin";
import { requireZmmcUser } from "@/server/session";
import { DiscoveryTabs, PageHead } from "../parts";
import { WaitlistComposer } from "./WaitlistComposer";

export const metadata: Metadata = { title: "Email the waiting list" };

export default async function WaitlistEmailPage() {
  const user = await requireZmmcUser();
  const tiles = await dayTiles(getDb(), user);
  const lists = tiles.filter((t) => t.waiting > 0).map((t) => ({ id: t.id, label: `${dateShort(t.dayDate)} (${t.waiting} waiting)` }));
  return (
    <div className="space-y-6">
      <PageHead
        title="Email the waiting list"
        intro="Tell waiting farmers which Saturdays still have space. Each email greets the farmer by name and ends with buttons to change date or leave the waiting list."
      />
      <DiscoveryTabs current="/admin/discovery/email" />
      <WaitlistComposer lists={lists} defaultSubject={WAITLIST_SUBJECT} defaultBody={WAITLIST_BODY} />
    </div>
  );
}
