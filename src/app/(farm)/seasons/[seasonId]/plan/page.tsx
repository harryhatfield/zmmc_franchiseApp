import type { Metadata } from "next";
import Link from "next/link";
import { SeasonPlanner } from "@/components/flock/SeasonPlanner";
import { linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { birdsAvailableToSplit } from "@/lib/flock";
import { getSeason, listBroods, seasonPlanInput } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { canManageSeasons } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { updateSeasonPlanAction } from "../../../actions";

export const metadata: Metadata = { title: "Season plan" };

export default async function SeasonPlanPage({ params }: { params: Promise<{ seasonId: string }> }) {
  const user = await requireFarmUser();
  const seasonId = routeId((await params).seasonId);
  const db = getDb();
  const season = await orNotFound(getSeason(db, user, seasonId));
  const broods = (await listBroods(db, user, { seasonId })).sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate));
  const { saved, ...initial } = seasonPlanInput(season, broods[0]?.arrivalDate);
  const actual = broods.map((b) => ({
    code: b.code,
    arrivalDate: b.arrivalDate,
    chicks: b.chicksDelivered,
    deaths: b.broodingDeaths + b.batchDeaths,
    alive:
      b.status === "brooding"
        ? birdsAvailableToSplit(b.chicksDelivered, b.broodingDeaths)
        : b.batches.reduce((n, x) => n + Math.max(0, x.chicksPlaced - x.ownDeaths), 0),
  }));

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href={`/seasons/${season.id}`} className={linkClass}>
            Season {season.name}
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Season plan</h1>
        <p className="mt-1 text-muted">
          Set the birds you are aiming for and your expected mortality. The planner works out how many deliveries and
          slaughter weeks you need, one batch a week.
        </p>
      </div>
      <SeasonPlanner
        seasonId={season.id}
        initial={initial}
        saved={saved}
        canSave={canManageSeasons(user, season.farmId) && season.status !== "closed"}
        action={updateSeasonPlanAction}
        actual={actual}
      />
    </div>
  );
}
