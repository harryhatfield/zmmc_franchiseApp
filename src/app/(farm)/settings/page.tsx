import type { Metadata } from "next";
import { FarmProfileFields } from "@/components/FarmProfileFields";
import { ActionForm, Field, SelectField } from "@/components/forms";
import { SignedInAs } from "@/components/AppShell";
import { cardClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { WEEKDAY_NAMES, weekdayName } from "@/lib/dates";
import { getFarm } from "@/server/data";
import { canManageFarmSettings } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { updateFarmProfileAction, updateFarmSettingsAction } from "../actions";

export const metadata: Metadata = { title: "Settings" };

const DAYS = WEEKDAY_NAMES.map((label, i) => ({ value: String(i + 1), label }));

export default async function SettingsPage() {
  const user = await requireFarmUser();
  const farm = await getFarm(getDb(), user, user.farmId);

  return (
    <div className="space-y-8">
      <h1 className="font-serif text-3xl font-semibold text-teal">Settings</h1>
      <SignedInAs user={user} farmName={farm.name} />

      <section aria-labelledby="slaughter" className={cardClass}>
        <h2 id="slaughter" className="mb-1 font-serif text-2xl font-semibold text-teal">
          Slaughter day
        </h2>
        <p className="mb-4 text-sm text-muted">Used to work out each batch&apos;s slaughter date from its target week.</p>
        {canManageFarmSettings(user, farm.id) ? (
          <ActionForm action={updateFarmSettingsAction} submitLabel="Save">
            <SelectField label="Day" name="slaughterWeekday" options={DAYS} defaultValue={String(farm.slaughterWeekday)} />
          </ActionForm>
        ) : (
          <p className="text-base">
            {weekdayName(farm.slaughterWeekday)}. The farm owner can change this.
          </p>
        )}
      </section>

      <section aria-labelledby="farm-details" className={cardClass}>
        <h2 id="farm-details" className="mb-1 font-serif text-2xl font-semibold text-teal">
          Farm details
        </h2>
        {canManageFarmSettings(user, farm.id) ? (
          <>
            <p className="mb-4 text-sm text-muted">How ZMMC contacts the farm.</p>
            <ActionForm action={updateFarmProfileAction} submitLabel="Save details" className="space-y-4">
              <FarmProfileFields farm={farm} />
              <Field label="CPH number (optional)" name="cph" defaultValue={farm.cph ?? ""} hint="County parish holding, for example 12/345/6789. Shown on the food chain information." inputMode="numeric" />
            </ActionForm>
          </>
        ) : (
          <p className="text-base">
            {[farm.contactName, farm.contactPhone, farm.town].filter(Boolean).join(" · ") || "Not given yet."} The farm
            owner can change these.
          </p>
        )}
      </section>
    </div>
  );
}
