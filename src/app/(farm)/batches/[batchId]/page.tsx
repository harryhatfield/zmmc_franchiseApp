import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, SelectField, TextAreaField } from "@/components/forms";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { BATCH_STAGE_LABELS, BREED_LABELS, GROW_OUT_WEEK_OPTIONS, slaughterDate, targetSlaughterWeekFor } from "@/lib/flock";
import { formatCount, formatDate, formatDateWithDay, formatPercent } from "@/lib/format";
import { getBatch } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { canEnterSeasonRecords } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { updateBatchAction } from "../../actions";

export const metadata: Metadata = { title: "Batch" };

const STAGES = (["pasture", "processed", "closed"] as const).map((value) => ({ value, label: BATCH_STAGE_LABELS[value] }));

export default async function BatchPage({ params }: { params: Promise<{ batchId: string }> }) {
  const user = await requireFarmUser();
  const batchId = routeId((await params).batchId);
  const { batch, brood, season, slaughterWeekday, deaths } = await orNotFound(getBatch(getDb(), user, batchId));
  const canEdit = canEnterSeasonRecords(user, season);
  const slaughterOn = batch.targetSlaughterWeek ? slaughterDate(batch.targetSlaughterWeek, slaughterWeekday) : null;

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href={`/broods/${brood.id}`} className={linkClass}>
            Brood {brood.code}
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Batch {batch.code}</h1>
        <p className="mt-1 text-muted">{BATCH_STAGE_LABELS[batch.stage]}</p>
      </div>

      <dl className={`${cardClass} grid grid-cols-2 gap-3 text-sm sm:grid-cols-3`}>
        <Item label="Birds at split" value={formatCount(batch.chicksPlaced)} />
        <Item label="Deaths since split" value={`${formatCount(deaths)} (${formatPercent(deaths, batch.chicksPlaced)})`} />
        <Item label="Breed" value={BREED_LABELS[batch.breed]} />
        <Item label="Chicks arrived" value={batch.arrivalDate ? formatDate(batch.arrivalDate) : "Not recorded"} />
        <Item label="Out to pasture" value={brood.splitDate ? formatDate(brood.splitDate) : "Not recorded"} />
        <Item
          label="Target slaughter"
          value={slaughterOn ? `${formatDateWithDay(slaughterOn)} (${batch.growOutWeeks} weeks)` : "Not set"}
        />
      </dl>

      {canEdit ? (
        <section aria-labelledby="edit" className={cardClass}>
          <h2 id="edit" className="mb-4 font-serif text-2xl font-semibold text-teal">
            Update batch
          </h2>
          <ActionForm action={updateBatchAction} submitLabel="Save">
            <input type="hidden" name="batchId" value={batch.id} />
            <SelectField label="Stage" name="stage" options={STAGES} defaultValue={batch.stage === "brooder" ? "pasture" : batch.stage} />
            <SelectField
              label="Slaughter age"
              name="growOutWeeks"
              defaultValue={String(batch.growOutWeeks)}
              options={GROW_OUT_WEEK_OPTIONS.map((w) => ({
                value: String(w),
                label: batch.arrivalDate
                  ? `${w} weeks, ${formatDateWithDay(slaughterDate(targetSlaughterWeekFor(batch.arrivalDate, w), slaughterWeekday))}`
                  : `${w} weeks`,
              }))}
              hint="Dates use your farm's slaughter day, set in Settings."
            />
            <TextAreaField label="Notes (optional)" name="notes" defaultValue={batch.notes ?? ""} />
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  );
}
