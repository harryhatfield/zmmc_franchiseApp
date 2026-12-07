import type { Metadata } from "next";
import Link from "next/link";
import { BroodCard } from "@/components/flock/BroodCard";
import { linkClass, primaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { todayInLondon, weekdayName } from "@/lib/dates";
import { slaughterDate } from "@/lib/flock";
import { formatCount, formatDateWithDay } from "@/lib/format";
import { getCurrentSeason, getFarm, listBroods, getMortalityAlertBps } from "@/server/data";
import { OwnerCards } from "@/components/OwnerCards";
import { canManageSeasons, canViewFinancials } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requireFarmUser();
  const db = getDb();
  const alertBps = await getMortalityAlertBps(db);
  const [farm, season] = await Promise.all([getFarm(db, user, user.farmId), getCurrentSeason(db, user)]);
  const today = todayInLondon();
  const ownerCards = canViewFinancials(user, user.farmId) ? <OwnerCards db={db} user={user} farmId={user.farmId} /> : null;

  if (!season) {
    return (
      <div className="space-y-6">
        <h1 className="font-serif text-3xl font-semibold text-teal">{farm.name}</h1>
        <p className="text-base">There is no current season yet.</p>
        {canManageSeasons(user, farm.id) ? (
          <Link href="/seasons" className={primaryButtonClass}>
            Set up a season
          </Link>
        ) : (
          <p className="text-muted">Ask the farm owner to set up the season.</p>
        )}
        {ownerCards}
      </div>
    );
  }

  const broods = await listBroods(db, user, { seasonId: season.id });
  const brooding = broods.filter((b) => b.status === "brooding");
  const upcoming = broods
    .flatMap((b) => b.batches)
    .filter((b) => b.stage === "pasture" && b.targetSlaughterWeek)
    .map((b) => ({ ...b, slaughterOn: slaughterDate(b.targetSlaughterWeek!, farm.slaughterWeekday) }))
    .filter((b) => b.slaughterOn >= today)
    .sort((a, b) => a.slaughterOn.localeCompare(b.slaughterOn));
  const onPasture = broods.flatMap((b) => b.batches).filter((b) => b.stage === "pasture");

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-teal">{farm.name}</h1>
        <p className="mt-1 text-muted">
          Season <Link href={`/seasons/${season.id}`} className={linkClass}>{season.name}</Link>. Slaughter day:{" "}
          {weekdayName(farm.slaughterWeekday)}.
        </p>
        <p className="mt-1">
          <Link href={`/seasons/${season.id}/plan`} className={linkClass}>
            {season.planTargetBirds
              ? `Season plan: aiming for ${formatCount(season.planTargetBirds)} birds`
              : "Plan the season"}
          </Link>
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Broods brooding" value={brooding.length} />
        <Stat label="Batches on pasture" value={onPasture.length} />
        <Stat label="Birds on pasture" value={onPasture.reduce((n, b) => n + b.chicksPlaced, 0)} />
      </dl>

      {upcoming.length > 0 ? (
        <section aria-labelledby="next-slaughter">
          <h2 id="next-slaughter" className="font-serif text-2xl font-semibold text-teal">
            Next slaughter
          </h2>
          <ul className="mt-3 space-y-2">
            {upcoming.slice(0, 3).map((b) => (
              <li key={b.id} className="flex justify-between gap-2 rounded-lg border border-teal/15 p-3">
                <Link href={`/batches/${b.id}`} className={linkClass}>
                  Batch {b.code}
                </Link>
                <span>{formatDateWithDay(b.slaughterOn)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="broods">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="broods" className="font-serif text-2xl font-semibold text-teal">
            Broods
          </h2>
          <Link href={`/seasons/${season.id}#add-brood`} className={linkClass}>
            Record a delivery
          </Link>
        </div>
        {broods.length === 0 ? (
          <p className="mt-3 text-muted">No chicks recorded yet this season.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {[...broods].reverse().map((b) => (
              <BroodCard key={b.id} brood={b} today={today} alertBps={alertBps} />
            ))}
          </ul>
        )}
      </section>

      {ownerCards}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-teal/15 bg-cream-50 p-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-2xl font-semibold text-ink">{formatCount(value)}</dd>
    </div>
  );
}
