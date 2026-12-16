import Link from "next/link";
import { linkClass } from "@/components/ui";
import type { SeasonWeeks, WeekDemand } from "@/server/data";
import { WeekTable } from "./WeekTable";

/** Birds on order for the season's coming slaughter weeks, or why there are none to show. */
export function ComingWeeks({ data, compact = false }: { data: { season: SeasonWeeks; weeks: WeekDemand[] }; compact?: boolean }) {
  const { season, weeks } = data;
  if (!season.season) {
    return (
      <p className="text-muted">
        There is no current season. Set one up under{" "}
        <Link href="/seasons" className={linkClass}>
          Seasons
        </Link>
        .
      </p>
    );
  }
  const planLink = (
    <Link href={`/seasons/${season.season.id}/plan`} className={linkClass}>
      season plan
    </Link>
  );
  return (
    <div className="space-y-3">
      {!season.planned ? (
        <p className="text-muted">
          {weeks.length ? "Showing only weeks with batches or days already set up. " : ""}Save the {season.season.name} {planLink} to see every slaughter week.
        </p>
      ) : weeks.length === 0 ? (
        <p className="text-muted">No slaughter weeks left in {season.season.name}.</p>
      ) : (
        <p className="text-sm text-muted">Slaughter weeks in the {season.season.name} {planLink}.</p>
      )}
      {weeks.length ? <WeekTable weeks={weeks} compact={compact} /> : null}
    </div>
  );
}
