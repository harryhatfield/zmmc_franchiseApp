import type { Metadata } from "next";
import Link from "next/link";
import { cardClass, linkClass, primaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { FARM_STATUS_LABELS } from "@/lib/farm-profile";
import { activeTicketCounts, listFarmDirectory } from "@/server/data";
import { canManageAllUsers } from "@/server/permissions";
import { requireZmmcUser } from "@/server/session";
import { viewAsFarmAction } from "../../actions";

export const metadata: Metadata = { title: "Farms" };

export default async function AdminPage() {
  const user = await requireZmmcUser();
  const db = getDb();
  const farms = await listFarmDirectory(db, user);
  const openTickets = await activeTicketCounts(db, user);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-teal">Farms</h1>
          <p className="mt-1 text-muted">{farms.length} farms in the network.</p>
        </div>
        {canManageAllUsers(user) ? (
          <Link href="/admin/farms/new" className={primaryButtonClass}>
            Add a farm
          </Link>
        ) : null}
      </div>

      <ul className="space-y-3">
        {farms.map((farm) => (
          <li key={farm.id} className={cardClass}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">
                <Link href={`/admin/farms/${farm.id}`} className={linkClass}>
                  {farm.name}
                </Link>
              </h2>
              <span className="text-sm text-muted">{FARM_STATUS_LABELS[farm.status]}</span>
            </div>
            <p className="mt-1 text-sm text-muted">
              {farm.owners.length ? `Owner: ${farm.owners.map((o) => o.name ?? o.email).join(", ")}` : "No owner yet"}
              {farm.territory ? ` · ${farm.territory}` : ""}
            </p>
            <p className={`mt-1 text-sm ${farm.profileMissing.length ? "text-gold-700" : "text-muted"}`}>
              {farm.profileMissing.length
                ? `Waiting for the owner's details (${farm.profileMissing.length} missing)`
                : `Details complete${farm.town ? ` · ${farm.town}` : ""}`}
            </p>
            {openTickets.get(farm.id) ? (
              <p className="mt-1 text-sm">
                <Link href={`/admin/tickets?farm=${farm.id}`} className={linkClass}>
                  {openTickets.get(farm.id)} open {openTickets.get(farm.id) === 1 ? "ticket" : "tickets"}
                </Link>
              </p>
            ) : null}
            <form action={viewAsFarmAction} className="mt-3">
              <input type="hidden" name="farmId" value={farm.id} />
              <button type="submit" className="min-h-11 text-base font-medium text-teal underline decoration-gold underline-offset-4">
                View as farmer portal
              </button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
