import Link from "next/link";
import { cardClass } from "@/components/ui";
import { BATCH_STAGE_LABELS, BREED_LABELS, broodLabel, broodSplitDueDate, broodingDay } from "@/lib/flock";
import { formatCount, formatDate, formatPercent } from "@/lib/format";
import { DEFAULT_MORTALITY_ALERT_BPS, isOverMortalityThreshold } from "@/lib/mortality";
import type { BroodSummary } from "@/server/data/broods";

/** One brood in a list: brooding progress, or its batches once split. */
export function BroodCard({
  brood,
  today,
  alertBps = DEFAULT_MORTALITY_ALERT_BPS,
}: {
  brood: BroodSummary;
  today: string;
  alertBps?: number;
}) {
  const due = broodSplitDueDate(brood.arrivalDate, brood.broodingDays);
  const day = broodingDay(brood.arrivalDate, today);
  const deaths = brood.broodingDeaths + brood.batchDeaths;
  const over = isOverMortalityThreshold(deaths, brood.chicksDelivered, alertBps);
  return (
    <li className={cardClass}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold text-ink">
          <Link href={`/broods/${brood.id}`} className="underline decoration-gold underline-offset-4 hover:text-gold-700">
            {broodLabel(brood.code)}
          </Link>
        </h3>
        <span className="text-sm text-muted">
          {formatCount(brood.chicksDelivered)} chicks, {BREED_LABELS[brood.breed]}
        </span>
      </div>
      <p className="mt-1 text-sm text-muted">Arrived {formatDate(brood.arrivalDate)}</p>

      {brood.status === "brooding" ? (
        <p className="mt-3 text-base">
          {day === null ? (
            <>Due to arrive {formatDate(brood.arrivalDate)}.</>
          ) : today >= due ? (
            <strong className="text-gold-700">Ready to split into batches (due {formatDate(due)}).</strong>
          ) : (
            <>
              Brooding, day {day} of {brood.broodingDays}. Split due {formatDate(due)}.
            </>
          )}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-teal/10 border-t border-teal/10">
          {brood.batches.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-2 py-2">
              <Link href={`/batches/${b.id}`} className="font-medium text-teal underline decoration-gold underline-offset-4">
                Batch {b.code}
              </Link>
              <span className="text-sm text-muted">
                {formatCount(b.chicksPlaced)} birds, {b.growOutWeeks} weeks, {BATCH_STAGE_LABELS[b.stage]}
              </span>
            </li>
          ))}
        </ul>
      )}

      <p className={`mt-2 text-sm ${over ? "font-semibold text-red-900" : "text-muted"}`}>
        Deaths so far: {formatCount(deaths)} ({formatPercent(deaths, brood.chicksDelivered)})
        {over ? `, at or above the ${alertBps / 100}% alert level` : ""}
      </p>
    </li>
  );
}
