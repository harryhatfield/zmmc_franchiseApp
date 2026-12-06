import type { Metadata } from "next";
import Link from "next/link";
import { BroodCard } from "@/components/flock/BroodCard";
import { ActionForm, Field, SelectField, TextAreaField } from "@/components/forms";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { todayInLondon } from "@/lib/dates";
import { BREED_LABELS, DEFAULT_BROODING_DAYS, DEFAULT_CHICKS_PER_BROOD, SEASON_STATUS_LABELS } from "@/lib/flock";
import { formatCount, formatDate } from "@/lib/format";
import { getSeason, listBroods, getMortalityAlertBps } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { canEnterSeasonRecords, canManageSeasons } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { createBroodAction, setSeasonStatusAction } from "../../actions";

export const metadata: Metadata = { title: "Season" };

const BREEDS = Object.entries(BREED_LABELS).map(([value, label]) => ({ value, label }));

export default async function SeasonPage({ params }: { params: Promise<{ seasonId: string }> }) {
  const user = await requireFarmUser();
  const seasonId = routeId((await params).seasonId);
  const db = getDb();
  const alertBps = await getMortalityAlertBps(db);
  const season = await orNotFound(getSeason(db, user, seasonId));
  const broods = await listBroods(db, user, { seasonId });
  const today = todayInLondon();
  const canAdd = canEnterSeasonRecords(user, season);
  const canManage = canManageSeasons(user, season.farmId);
  const chicks = broods.reduce((n, b) => n + b.chicksDelivered, 0);

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href="/seasons" className={linkClass}>
            Seasons
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Season {season.name}</h1>
        <p className="mt-1 text-muted">
          {SEASON_STATUS_LABELS[season.status]}
          {season.startDate ? `, from ${formatDate(season.startDate)}` : ""}
          {season.endDate ? ` to ${formatDate(season.endDate)}` : ""}. {broods.length} broods, {formatCount(chicks)}{" "}
          chicks delivered.
        </p>
        <p className="mt-2">
          <Link href={`/seasons/${season.id}/plan`} className={linkClass}>
            {season.planTargetBirds ? `Season plan: aiming for ${formatCount(season.planTargetBirds)} birds` : "Plan the season"}
          </Link>
        </p>
        {season.status === "closed" ? (
          <p className="mt-2 rounded-md bg-cream-50 p-3 text-sm">This season is closed. Its records are read-only.</p>
        ) : null}
      </div>

      {canManage && season.status !== "closed" ? (
        <div className="flex flex-wrap gap-3">
          {season.status === "planning" ? (
            <ActionForm action={setSeasonStatusAction} submitLabel="Make current season" submitClassName={secondaryButtonClass} className="space-y-2">
              <input type="hidden" name="seasonId" value={season.id} />
              <input type="hidden" name="status" value="active" />
            </ActionForm>
          ) : null}
          <details className="w-full">
            <summary className="min-h-11 cursor-pointer py-2 text-base font-medium text-teal">Close this season</summary>
            <div className="mt-2 space-y-2 rounded-md border border-red-800/20 p-3">
              <p className="text-sm">Closing makes every record in the season read-only. It cannot be undone.</p>
              <ActionForm action={setSeasonStatusAction} submitLabel="Close season" submitClassName={secondaryButtonClass} className="space-y-2">
                <input type="hidden" name="seasonId" value={season.id} />
                <input type="hidden" name="status" value="closed" />
              </ActionForm>
            </div>
          </details>
        </div>
      ) : null}

      <section aria-labelledby="broods">
        <h2 id="broods" className="font-serif text-2xl font-semibold text-teal">
          Broods
        </h2>
        {broods.length === 0 ? (
          <p className="mt-3 text-muted">No chicks recorded in this season yet.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {[...broods].reverse().map((b) => (
              <BroodCard key={b.id} brood={b} today={today} alertBps={alertBps} />
            ))}
          </ul>
        )}
      </section>

      {canAdd ? (
        <section id="add-brood" aria-labelledby="add-brood-title" className={cardClass}>
          <h2 id="add-brood-title" className="mb-1 font-serif text-2xl font-semibold text-teal">
            Record a chick delivery
          </h2>
          <p className="mb-4 text-sm text-muted">
            One delivery is one brood: {DEFAULT_CHICKS_PER_BROOD} chicks unless you change it, brooded together for{" "}
            {DEFAULT_BROODING_DAYS} days, then split into two batches for slaughter at 9 and 10 weeks.
          </p>
          <ActionForm action={createBroodAction} submitLabel="Save delivery">
            <input type="hidden" name="seasonId" value={season.id} />
            <Field label="Date the chicks arrived" name="arrivalDate" type="date" defaultValue={today} required />
            <Field
              label="Chicks delivered"
              name="chicksDelivered"
              type="number"
              inputMode="numeric"
              min={1}
              defaultValue={DEFAULT_CHICKS_PER_BROOD}
              required
            />
            <SelectField label="Breed" name="breed" options={BREEDS} defaultValue="hubbard_787" />
            <Field
              label="Brooding days"
              name="broodingDays"
              type="number"
              inputMode="numeric"
              min={1}
              max={42}
              defaultValue={DEFAULT_BROODING_DAYS}
              required
            />
            <TextAreaField label="Notes (optional)" name="notes" />
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}
