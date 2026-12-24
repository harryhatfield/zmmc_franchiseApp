import type { Metadata } from "next";
import Link from "next/link";
import { SectionTabs } from "@/components/SectionTabs";
import { ActionForm, Field, SelectField } from "@/components/forms";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { todayInLondon } from "@/lib/dates";
import { formatDateWithDay } from "@/lib/format";
import { comingWeeks, getCurrentSeason, listBatches, listSlaughterDays } from "@/server/data";
import { ComingWeeks } from "@/components/orders/ComingWeeks";
import { canManageFarmSettings, canViewFinancials } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { createSlaughterDayAction } from "./actions";

export const metadata: Metadata = { title: "Slaughter" };

export default async function SlaughterPage() {
  const user = await requireFarmUser();
  const db = getDb();
  const days = await listSlaughterDays(db, user, user.farmId);
  const season = await getCurrentSeason(db, user, user.farmId);
  const weeks = await comingWeeks(db, user, { farmId: user.farmId, weeks: 2 });
  const seasonBatches = season ? await listBatches(db, user, { farmId: user.farmId, seasonId: season.id }) : [];

  return (
    <div className="space-y-8">
      <SectionTabs section="processing" current="/slaughter" money={canViewFinancials(user, user.farmId)} />
      <div>
        <h1 className="font-serif text-3xl font-semibold text-teal">Slaughter</h1>
        <p className="mt-1 text-muted">Each bird as it is slaughtered, any unfit for consumption, and the cold chain: birds into the fridge and its temperature.</p>
        {canManageFarmSettings(user, user.farmId) ? (
          <p className="mt-2">
            <Link href="/slaughter/assist" className={linkClass}>
              Set up iPads for Slaughter Assist
            </Link>
          </p>
        ) : null}
      </div>

      <section aria-labelledby="on-order" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="on-order" className="font-serif text-2xl font-semibold text-teal">
            Birds on order
          </h2>
          <Link href="/orders" className={`${linkClass} text-sm`}>
            Customer orders
          </Link>
        </div>
        <ComingWeeks data={weeks} compact />
      </section>

      {days.length === 0 ? (
        <p className="text-muted">No slaughter days yet.</p>
      ) : (
        <ul className="space-y-3">
          {days.map((d) => (
            <li key={d.day.id} className={`${cardClass} flex flex-wrap items-baseline justify-between gap-2`}>
              <Link href={`/slaughter/${d.day.id}`} className={`${linkClass} text-lg`}>
                {formatDateWithDay(d.day.date)}
              </Link>
              <span className="text-sm text-muted">
                {d.birds} {d.birds === 1 ? "bird" : "birds"} · {d.unfit} unfit
                {d.batchCode ? ` · batch ${d.batchCode}` : ""}
                {d.otherFarm ? ` · birds from ${d.otherFarm}` : ""}
                {d.day.finishedAt ? " · finished" : " · in progress"}
                {d.seasonStatus !== "active" ? ` · ${d.seasonName}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}

      <section aria-labelledby="new-day" className={cardClass}>
        <h2 id="new-day" className="mb-4 font-serif text-2xl font-semibold text-teal">
          Start a slaughter day
        </h2>
        {season ? (
          <ActionForm action={createSlaughterDayAction} submitLabel="Start slaughter day" pendingLabel="Starting">
            <input type="hidden" name="seasonId" value={season.id} />
            <Field label="Date" name="date" type="date" defaultValue={todayInLondon()} required />
            <SelectField
              label="Batch being slaughtered (optional)"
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
