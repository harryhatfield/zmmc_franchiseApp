import type { Metadata } from "next";
import { ActionForm, Field } from "@/components/forms";
import { cardClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatBps } from "@/lib/fees";
import { formatDate } from "@/lib/format";
import { BASIS_LABELS, COST_BASIS, COST_CATEGORIES, COST_HINTS, COST_LABELS, formatPerBird } from "@/lib/pnl";
import { getCostStandards, getNetworkSettings, getZmmcDetails } from "@/server/data";
import { canManageNetworkSettings } from "@/server/permissions";
import { requireZmmcUser } from "@/server/session";
import { saveCostStandardsAction, saveMortalityAlertAction } from "../../actions";
import { ZmmcDetailsForm } from "./ZmmcDetailsForm";

export const metadata: Metadata = { title: "Settings" };

/** Network settings: the mortality alert, standard costs for the P&L budget, and ZMMC's details. Admin edits, ops read. */
export default async function AdminSettingsPage() {
  const user = await requireZmmcUser();
  const db = getDb();
  const [network, standards, zmmc] = await Promise.all([getNetworkSettings(db), getCostStandards(db), getZmmcDetails(db)]);
  const canEdit = canManageNetworkSettings(user);
  const plain = (c: number) => (c ? (c / 10_000).toString() : "");
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-teal">Settings</h1>
        <p className="mt-1 text-muted">For the whole network. {canEdit ? "" : "Only a ZMMC admin can change them."}</p>
      </div>

      <section aria-labelledby="mortality" className={`${cardClass} space-y-4`}>
        <div>
          <h2 id="mortality" className="font-serif text-2xl font-semibold text-teal">
            Mortality alert
          </h2>
          <p className="text-sm text-muted">
            Broods, batches and dashboards turn red when mortality reaches this level. Now {formatBps(network.mortalityAlertBps)}
            {network.updatedAt ? `, last changed ${formatDate(network.updatedAt)}${network.updatedBy ? ` by ${network.updatedBy}` : ""}` : ""}.
          </p>
        </div>
        {canEdit ? (
          <ActionForm action={saveMortalityAlertAction} submitLabel="Save alert" pendingLabel="Saving" submitClassName={secondaryButtonClass}>
            <div className="max-w-xs">
              <Field label="Alert at (%)" name="alert" inputMode="decimal" required defaultValue={String(network.mortalityAlertBps / 100)} />
            </div>
          </ActionForm>
        ) : null}
      </section>

      <section aria-labelledby="standards" className={`${cardClass} space-y-4`}>
        <div>
          <h2 id="standards" className="font-serif text-2xl font-semibold text-teal">
            Standard costs
          </h2>
          <p className="text-sm text-muted">
            The budget on every farm&apos;s P&amp;L: pounds per bird, excluding VAT. Chicks, feed, bedding and vet are per chick placed; packaging, processing, labour and
            delivery per bird slaughtered. A change applies to every season&apos;s budget.
          </p>
        </div>
        {canEdit ? (
          <ActionForm action={saveCostStandardsAction} submitLabel="Save standard costs" pendingLabel="Saving" submitClassName={secondaryButtonClass}>
            <div className="grid gap-4 sm:grid-cols-2">
              {COST_CATEGORIES.map((c) => (
                <Field
                  key={c}
                  label={`${COST_LABELS[c]} (£ ${BASIS_LABELS[COST_BASIS[c]]})`}
                  name={c}
                  inputMode="decimal"
                  defaultValue={plain(standards[c])}
                  hint={COST_HINTS[c]}
                />
              ))}
            </div>
          </ActionForm>
        ) : (
          <dl className="grid gap-2 sm:grid-cols-2">
            {COST_CATEGORIES.map((c) => (
              <div key={c}>
                <dt className="text-sm text-muted">{COST_LABELS[c]}</dt>
                <dd>{standards[c] ? `${formatPerBird(standards[c])} ${BASIS_LABELS[COST_BASIS[c]]}` : "Not set"}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <ZmmcDetailsForm details={zmmc} canEdit={canEdit} />
    </div>
  );
}
