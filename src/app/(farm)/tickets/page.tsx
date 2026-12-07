import type { Metadata } from "next";
import Link from "next/link";
import { SectionTabs } from "@/components/SectionTabs";
import { TicketList } from "@/components/tickets/TicketParts";
import { primaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { listFarmTickets } from "@/server/data";
import { requireFarmUser } from "@/server/session";

export const metadata: Metadata = { title: "Support" };

export default async function TicketsPage() {
  const user = await requireFarmUser();
  const rows = await listFarmTickets(getDb(), user, user.farmId);
  const active = rows.filter((r) => r.ticket.status !== "closed");
  const closed = rows.filter((r) => r.ticket.status === "closed");

  return (
    <div className="space-y-8">
      <SectionTabs section="support" current="/tickets" money={false} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-teal">Support</h1>
          <p className="mt-1 text-muted">Raise a problem with ZMMC and follow the replies here.</p>
        </div>
        <Link href="/tickets/new" className={primaryButtonClass}>
          New ticket
        </Link>
      </div>

      <section aria-labelledby="active" className="space-y-3">
        <h2 id="active" className="font-serif text-2xl font-semibold text-teal">
          Open tickets
        </h2>
        {active.length ? <TicketList rows={active} hrefBase="/tickets" showFarm={false} /> : <p className="text-muted">Nothing open.</p>}
      </section>

      {closed.length ? (
        <section aria-labelledby="closed" className="space-y-3">
          <h2 id="closed" className="font-serif text-2xl font-semibold text-teal">
            Closed
          </h2>
          <TicketList rows={closed} hrefBase="/tickets" showFarm={false} />
        </section>
      ) : null}
    </div>
  );
}
