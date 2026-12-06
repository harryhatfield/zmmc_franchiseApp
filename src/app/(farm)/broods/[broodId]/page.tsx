import type { Metadata } from "next";
import Link from "next/link";
import { MortalityEntries, MortalityForm, MortalitySummary } from "@/components/flock/Mortality";
import { SplitForm } from "@/components/flock/SplitForm";
import { ActionForm, Field, SelectField, TextAreaField } from "@/components/forms";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { todayInLondon } from "@/lib/dates";
import {
  BATCHES_PER_BROOD,
  BATCH_STAGE_LABELS,
  BREED_LABELS,
  BROOD_STATUS_LABELS,
  birdsAvailableToSplit,
  broodSplitDueDate,
  broodingDay,
  slaughterDate,
  broodLabel,
} from "@/lib/flock";
import { formatCount, formatDate, formatDateWithDay, formatPercent } from "@/lib/format";
import { batchMortality } from "@/lib/mortality";
import { getBrood, getFarm, getMortalityAlertBps, listCurrentMortality } from "@/server/data";
import { MAX_BATCHES_PER_BROOD } from "@/server/data/broods";
import { orNotFound, routeId } from "@/server/pages";
import { canEnterSeasonRecords } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { splitBroodAction, updateBroodAction } from "../../actions";

export const metadata: Metadata = { title: "Brood" };

const BREEDS = Object.entries(BREED_LABELS).map(([value, label]) => ({ value, label }));

export default async function BroodPage({ params }: { params: Promise<{ broodId: string }> }) {
  const user = await requireFarmUser();
  const broodId = routeId((await params).broodId);
  const db = getDb();
  const { brood, season } = await orNotFound(getBrood(db, user, broodId));
  const farm = await getFarm(db, user, brood.farmId);
  const today = todayInLondon();
  const due = broodSplitDueDate(brood.arrivalDate, brood.broodingDays);
  const day = broodingDay(brood.arrivalDate, today);
  const available = birdsAvailableToSplit(brood.chicksDelivered, brood.broodingDeaths);
  const canRecord = canEnterSeasonRecords(user, season);
  const canEdit = canRecord && brood.status === "brooding";
  const [alertBps, broodingEntries] = await Promise.all([
    getMortalityAlertBps(db),
    listCurrentMortality(db, { farmId: brood.farmId, broodId: brood.id, batchId: null }),
  ]);
  const batchesInOrder = [...brood.batches].sort((a, b) => a.code.localeCompare(b.code));
  const shares = batchMortality(brood.broodingDeaths, batchesInOrder);
  const broodingEnd = brood.splitDate ?? today;

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href={`/seasons/${season.id}`} className={linkClass}>
            Season {season.name}
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">{broodLabel(brood.code)}</h1>
        <p className="mt-1 text-muted">{BROOD_STATUS_LABELS[brood.status]}</p>
      </div>

      <dl className={`${cardClass} grid grid-cols-2 gap-3 text-sm sm:grid-cols-3`}>
        <Item label="Arrived" value={formatDate(brood.arrivalDate)} />
        <Item label="Chicks delivered" value={formatCount(brood.chicksDelivered)} />
        <Item label="Breed" value={BREED_LABELS[brood.breed]} />
        <Item
          label={brood.status === "split" ? "Split on" : "Split due"}
          value={formatDate(brood.splitDate ?? due)}
        />
        <Item
          label="Deaths while brooding"
          value={`${formatCount(brood.broodingDeaths)} (${formatPercent(brood.broodingDeaths, brood.chicksDelivered)})`}
        />
        {brood.status === "brooding" && day !== null ? (
          <Item label="Brooding day" value={day > brood.broodingDays ? `${day} (split overdue)` : `${day} of ${brood.broodingDays}`} />
        ) : (
          <Item label="Deaths after split" value={formatCount(brood.batchDeaths)} />
        )}
        {brood.notes ? <Item label="Notes" value={brood.notes} /> : null}
      </dl>

      {brood.status === "brooding" ? (
        <MortalitySummary
          deaths={brood.broodingDeaths}
          of={brood.chicksDelivered}
          alertBps={alertBps}
          rows={[{ label: "Alive now", value: formatCount(available) }]}
        />
      ) : null}

      {canEdit && today >= brood.arrivalDate ? (
        <MortalityForm
          broodId={brood.id}
          batchId={null}
          today={today}
          minDate={brood.arrivalDate}
          maxDate={today}
          heading="Record deaths"
        />
      ) : canEdit ? (
        <p className={`${cardClass} text-muted`}>
          You can record deaths from the day the chicks arrive, {formatDateWithDay(brood.arrivalDate)}.
        </p>
      ) : null}

      {brood.status === "split" ? (
        <section aria-labelledby="batches">
          <h2 id="batches" className="font-serif text-2xl font-semibold text-teal">
            Batches
          </h2>
          <ul className="mt-3 space-y-2">
            {batchesInOrder.map((b, i) => (
              <li key={b.id} className={`${cardClass} flex flex-wrap items-center justify-between gap-2`}>
                <Link href={`/batches/${b.id}`} className={linkClass}>
                  Batch {b.code}
                </Link>
                <span className="text-sm text-muted">
                  {formatCount(b.chicksPlaced)} birds, {b.growOutWeeks} weeks
                  {b.targetSlaughterWeek
                    ? `, ${formatDateWithDay(slaughterDate(b.targetSlaughterWeek, farm.slaughterWeekday))}`
                    : ""}
                  . {BATCH_STAGE_LABELS[b.stage]}
                </span>
                <span className="w-full text-sm">
                  Deaths {formatCount(shares[i].deaths)} ({formatPercent(shares[i].deaths, shares[i].startingBirds)}):{" "}
                  {formatCount(shares[i].broodingShare)} share of brooding, {formatCount(shares[i].ownDeaths)} since the
                  split
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted">
            Deaths while brooding are shared evenly across the batches. Record new deaths on each batch&apos;s page.
          </p>
        </section>
      ) : null}

      {canEdit ? (
        <section aria-labelledby="split" className={cardClass}>
          <h2 id="split" className="mb-1 font-serif text-2xl font-semibold text-teal">
            Split into batches
          </h2>
          <p className="mb-4 text-sm text-muted">
            When brooding ends, record how many birds go into each batch and their slaughter age (9 and 10 weeks
            unless you change it). This can only be done once, so check the numbers first.
          </p>
          <SplitForm
            action={splitBroodAction}
            broodId={brood.id}
            available={available}
            arrivalDate={brood.arrivalDate}
            slaughterWeekday={farm.slaughterWeekday}
            defaultSplitDate={today < due ? due : today}
            defaultBatches={BATCHES_PER_BROOD}
            maxBatches={MAX_BATCHES_PER_BROOD}
          />
        </section>
      ) : null}

      <MortalityEntries
        entries={broodingEntries}
        canCorrect={canRecord}
        minDate={brood.arrivalDate}
        maxDate={broodingEnd}
        title="Deaths while brooding"
      />

      {canEdit ? (
        <details className={cardClass}>
          <summary className="min-h-11 cursor-pointer py-2 text-base font-medium text-teal">Correct delivery details</summary>
          <div className="mt-4">
            <ActionForm action={updateBroodAction} submitLabel="Save changes" submitClassName={secondaryButtonClass}>
              <input type="hidden" name="broodId" value={brood.id} />
              <Field label="Date the chicks arrived" name="arrivalDate" type="date" defaultValue={brood.arrivalDate} required />
              <Field
                label="Chicks delivered"
                name="chicksDelivered"
                type="number"
                inputMode="numeric"
                min={1}
                defaultValue={brood.chicksDelivered}
                required
              />
              <SelectField label="Breed" name="breed" options={BREEDS} defaultValue={brood.breed} />
              <Field
                label="Brooding days"
                name="broodingDays"
                type="number"
                inputMode="numeric"
                min={1}
                max={42}
                defaultValue={brood.broodingDays}
                required
              />
              <TextAreaField label="Notes (optional)" name="notes" defaultValue={brood.notes ?? ""} />
            </ActionForm>
          </div>
        </details>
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
