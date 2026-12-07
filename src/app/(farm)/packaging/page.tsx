import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field, SelectField } from "@/components/forms";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { todayInLondon } from "@/lib/dates";
import { formatDateWithDay } from "@/lib/format";
import { getCurrentSeason, listBatches, listPackagingDays, slaughterDaysForPackaging } from "@/server/data";
import { canViewFinancials } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { createPackagingDayAction } from "./actions";

export const metadata: Metadata = { title: "Packing" };

export default async function PackagingPage() {
  const user = await requireFarmUser();
  const db = getDb();
  const days = await listPackagingDays(db, user, user.farmId);
  const season = await getCurrentSeason(db, user, user.farmId);
  const seasonBatches = season ? await listBatches(db, user, { farmId: user.farmId, seasonId: season.id }) : [];
  const slaughterDays = season ? await slaughterDaysForPackaging(db, user, season.id, user.farmId) : [];
  const money = canViewFinancials(user, user.farmId);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-teal">Packing</h1>
          <p className="mt-1 text-muted">Orders for each packaging day, weighed bird by bird, then invoiced.</p>
        </div>
        {money ? (
          <p className="flex flex-wrap gap-4 text-sm">
            <Link href="/orders" className={linkClass}>
              Customer orders
            </Link>
            <Link href="/sales/customers" className={linkClass}>
              Customers
            </Link>
            <Link href="/sales/prices" className={linkClass}>
              Prices and invoicing
            </Link>
            <Link href="/sales/pipeline" className={linkClass}>
              Sales pipeline
            </Link>
            <Link href="/fees" className={linkClass}>
              Fees
            </Link>
          </p>
        ) : (
          <p className="text-sm">
            <Link href="/orders" className={linkClass}>
              Customer orders
            </Link>
          </p>
        )}
      </div>

      {days.length === 0 ? (
        <p className="text-muted">No packaging days yet.</p>
      ) : (
        <ul className="space-y-3">
          {days.map((d) => (
            <li key={d.day.id} className={`${cardClass} flex flex-wrap items-baseline justify-between gap-2`}>
              <Link href={`/packaging/${d.day.id}`} className={`${linkClass} text-lg`}>
                {formatDateWithDay(d.day.date)}
              </Link>
              <span className="text-sm text-muted">
                {d.orders} {d.orders === 1 ? "order" : "orders"} · {d.birds} birds weighed
                {d.batchCode ? ` · batch ${d.batchCode}` : ""}
                {d.seasonStatus !== "active" ? ` · ${d.seasonName}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}

      <section aria-labelledby="new-day" className={cardClass}>
        <h2 id="new-day" className="mb-4 font-serif text-2xl font-semibold text-teal">
          New packaging day
        </h2>
        {season ? (
          <ActionForm action={createPackagingDayAction} submitLabel="Add packaging day" pendingLabel="Adding">
            <input type="hidden" name="seasonId" value={season.id} />
            <Field label="Date" name="date" type="date" defaultValue={todayInLondon()} required />
            {slaughterDays.length ? (
              <SelectField
                label="Birds from slaughter on"
                name="slaughterDayId"
                hint="The batch is taken from the slaughter day."
                options={[{ value: "", label: "Not set" }, ...slaughterDays.map((d) => ({ value: d.id, label: formatDateWithDay(d.date) }))]}
              />
            ) : null}
            <SelectField
              label="Batch being packed (optional)"
              hint="Set customer orders due that week are added to the day."
              name="batchId"
              options={[{ value: "", label: "Not set" }, ...seasonBatches.map((b) => ({ value: b.id, label: `Batch ${b.code}` }))]}
            />
          </ActionForm>
        ) : (
          <p className="text-muted">Start a current season first, under Seasons.</p>
        )}
      </section>
    </div>
  );
}
