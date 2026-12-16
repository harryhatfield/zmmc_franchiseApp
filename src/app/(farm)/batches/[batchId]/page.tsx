import type { Metadata } from "next";
import Link from "next/link";
import { MortalityEntries, MortalityForm, MortalitySummary } from "@/components/flock/Mortality";
import { ActionForm, SelectField, TextAreaField } from "@/components/forms";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { BATCH_STAGE_LABELS, BREED_LABELS, GROW_OUT_WEEK_OPTIONS, broodLabel, slaughterDate, targetSlaughterWeekFor } from "@/lib/flock";
import { todayInLondon } from "@/lib/dates";
import { formatCount, formatDate, formatDateWithDay } from "@/lib/format";
import { batchMortality } from "@/lib/mortality";
import { getBatch, getBrood, getMortalityAlertBps, listCurrentMortality } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { canEnterSeasonRecords } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { updateBatchAction } from "../../actions";

export const metadata: Metadata = { title: "Batch" };

const STAGES = (["pasture", "processed", "closed"] as const).map((value) => ({ value, label: BATCH_STAGE_LABELS[value] }));

export default async function BatchPage({ params }: { params: Promise<{ batchId: string }> }) {
  const user = await requireFarmUser();
  const batchId = routeId((await params).batchId);
  const db = getDb();
  const { batch, brood, season, slaughterWeekday } = await orNotFound(getBatch(db, user, batchId));
  const canEdit = canEnterSeasonRecords(user, season);
  const today = todayInLondon();
  const [{ brood: summary }, alertBps, entries] = await Promise.all([
    getBrood(db, user, brood.id),
    getMortalityAlertBps(db),
    listCurrentMortality(db, { farmId: batch.farmId, broodId: brood.id, batchId: batch.id }),
  ]);
  const siblings = [...summary.batches].sort((a, b) => a.code.localeCompare(b.code));
  const m = batchMortality(summary.broodingDeaths, siblings)[siblings.findIndex((b) => b.id === batch.id)];
  const splitOn = brood.splitDate ?? today;
  const slaughterOn = batch.targetSlaughterWeek ? slaughterDate(batch.targetSlaughterWeek, slaughterWeekday) : null;

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href={`/broods/${brood.id}`} className={linkClass}>
            {broodLabel(brood.code)}
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Batch {batch.code}</h1>
        <p className="mt-1 text-muted">{BATCH_STAGE_LABELS[batch.stage]}</p>
      </div>

      <dl className={`${cardClass} grid grid-cols-2 gap-3 text-sm sm:grid-cols-3`}>
        <Item label="Birds at split" value={formatCount(batch.chicksPlaced)} />
        <Item label="Breed" value={BREED_LABELS[batch.breed]} />
        <Item label="Chicks arrived" value={batch.arrivalDate ? formatDate(batch.arrivalDate) : "Not recorded"} />
        <Item label="Out to pasture" value={brood.splitDate ? formatDate(brood.splitDate) : "Not recorded"} />
        <Item
          label="Target slaughter"
          value={slaughterOn ? `${formatDateWithDay(slaughterOn)} (${batch.growOutWeeks} weeks)` : "Not set"}
        />
      </dl>

      <MortalitySummary
        deaths={m.deaths}
        of={m.startingBirds}
        alertBps={alertBps}
        rows={[
          { label: "Share of brooding deaths", value: formatCount(m.broodingShare) },
          { label: "Deaths since split", value: formatCount(m.ownDeaths) },
          { label: "Alive now", value: formatCount(m.alive) },
        ]}
      />

      {canEdit && batch.stage === "pasture" && today >= splitOn ? (
        <MortalityForm
          broodId={brood.id}
          batchId={batch.id}
          today={today}
          minDate={splitOn}
          maxDate={today}
          heading="Record deaths"
        />
      ) : null}

      <MortalityEntries entries={entries} canCorrect={canEdit} minDate={splitOn} maxDate={today} />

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
