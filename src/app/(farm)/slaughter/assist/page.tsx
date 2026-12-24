import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, Field } from "@/components/forms";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { env } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import { getAssistSetup, getFarm } from "@/server/data";
import { canManageFarmSettings } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { addDeviceAction, addPersonAction, removePersonAction, revokeDeviceAction } from "./actions";

export const metadata: Metadata = { title: "Slaughter Assist" };

export default async function AssistSetupPage() {
  const user = await requireFarmUser();
  if (!canManageFarmSettings(user, user.farmId)) redirect("/slaughter");
  const db = getDb();
  const { people, devices } = await getAssistSetup(db, user, user.farmId);
  const farm = await getFarm(db, user, user.farmId);
  const address = `${env().NEXT_PUBLIC_APP_URL.replace(/^https?:\/\//, "").replace(/\/$/, "")}/assist`;

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href="/slaughter" className={linkClass}>
            Slaughter
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Slaughter Assist</h1>
        <p className="mt-1 text-muted">The iPads used on slaughter day, and the names staff tap on them.</p>
      </div>

      {farm.cph ? null : (
        <p className="rounded-md border border-gold-700 bg-cream-50 px-3 py-2">
          The farm has no CPH number yet, and the food chain information needs one.{" "}
          <Link href="/settings" className={linkClass}>
            Add it in Settings
          </Link>
        </p>
      )}

      <p className="text-muted">
        {farm.fsaApprovalNumber
          ? `FSA approved site, number ${farm.fsaApprovalNumber}. Birds from other farms can be slaughtered here.`
          : "This site is not FSA approved, so it can only slaughter birds reared here. ZMMC changes this once the FSA approves the site."}
      </p>

      <section aria-labelledby="people" className={cardClass}>
        <h2 id="people" className="mb-1 font-serif text-2xl font-semibold text-teal">
          Names
        </h2>
        <p className="mb-4 text-sm text-muted">Staff tap their name when they join a station, so every record shows who made it. They do not need an email or a sign in.</p>
        {people.length ? (
          <ul className="mb-4 divide-y divide-teal/10">
            {people.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-base font-medium">{p.name}</span>
                <ActionForm action={removePersonAction} submitLabel="Remove" pendingLabel="Removing" className="" submitClassName={secondaryButtonClass}>
                  <input type="hidden" name="personId" value={p.id} />
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : null}
        <ActionForm action={addPersonAction} submitLabel="Add name" pendingLabel="Adding" resetOnSuccess>
          <Field label="Name" name="name" autoComplete="off" maxLength={40} />
        </ActionForm>
      </section>

      <section aria-labelledby="ipads" className={cardClass}>
        <h2 id="ipads" className="mb-1 font-serif text-2xl font-semibold text-teal">
          iPads
        </h2>
        <p className="mb-4 text-sm text-muted">An iPad set up here opens Slaughter Assist only. It cannot see prices, invoices or anything else in the app.</p>
        {devices.length ? (
          <ul className="mb-4 divide-y divide-teal/10">
            {devices.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <span className="block text-base font-medium">{d.name}</span>
                  <span className="text-sm text-muted">{d.lastSeenAt ? `Last used ${formatDateTime(d.lastSeenAt)}` : "Not used yet"}</span>
                </span>
                <ActionForm action={revokeDeviceAction} submitLabel="Switch off" pendingLabel="Switching off" className="" submitClassName={secondaryButtonClass}>
                  <input type="hidden" name="deviceId" value={d.id} />
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : null}
        <h3 className="mb-2 text-lg font-semibold">Add an iPad</h3>
        <ol className="mb-4 list-decimal space-y-1 pl-5">
          <li>
            On the iPad, open Safari and go to <strong>{address}</strong>
          </li>
          <li>Tap Share, then Add to Home Screen. Open Slaughter Assist from the home screen.</li>
          <li>Get a code here and type it into the iPad.</li>
        </ol>
        <ActionForm action={addDeviceAction} submitLabel="Get a code" pendingLabel="Getting a code">
          <Field label="Name for this iPad" name="deviceName" placeholder="iPad 1" autoComplete="off" maxLength={40} />
        </ActionForm>
      </section>
    </div>
  );
}
