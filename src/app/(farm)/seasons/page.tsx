import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field } from "@/components/forms";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { SEASON_STATUS_LABELS } from "@/lib/flock";
import { formatDate } from "@/lib/format";
import { listSeasons } from "@/server/data";
import { canManageSeasons } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { createSeasonAction } from "../actions";

export const metadata: Metadata = { title: "Seasons" };

export default async function SeasonsPage() {
  const user = await requireFarmUser();
  const seasons = await listSeasons(getDb(), user);
  const hasCurrent = seasons.some((s) => s.status === "active");
  const nextYear = new Date().getFullYear() + 1;

  return (
    <div className="space-y-8">
      <h1 className="font-serif text-3xl font-semibold text-teal">Seasons</h1>

      {seasons.length === 0 ? (
        <p className="text-muted">No seasons yet.</p>
      ) : (
        <ul className="space-y-3">
          {seasons.map((s) => (
            <li key={s.id} className={`${cardClass} flex flex-wrap items-center justify-between gap-2`}>
              <Link href={`/seasons/${s.id}`} className={`${linkClass} text-lg`}>
                {s.name}
              </Link>
              <span className="text-sm text-muted">
                {SEASON_STATUS_LABELS[s.status]}
                {s.startDate ? `, from ${formatDate(s.startDate)}` : ""}
                {s.endDate ? ` to ${formatDate(s.endDate)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canManageSeasons(user, user.farmId) ? (
        <section aria-labelledby="new-season" className={cardClass}>
          <h2 id="new-season" className="mb-4 font-serif text-2xl font-semibold text-teal">
            New season
          </h2>
          <ActionForm action={createSeasonAction} submitLabel="Create season" pendingLabel="Creating">
            <Field label="Year" name="year" type="number" inputMode="numeric" defaultValue={nextYear} required />
            <Field label="Name" name="name" hint="Leave blank to use the year." maxLength={60} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Start date (optional)" name="startDate" type="date" />
              <Field label="End date (optional)" name="endDate" type="date" />
            </div>
            {!hasCurrent ? (
              <label className="flex min-h-11 items-center gap-3 text-base">
                <input type="checkbox" name="makeCurrent" defaultChecked className="size-5 accent-teal" />
                Make this the current season
              </label>
            ) : (
              <p className="text-sm text-muted">It will start in planning. Close the current season before making it current.</p>
            )}
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}
