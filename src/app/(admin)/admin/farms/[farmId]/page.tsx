import type { Metadata } from "next";
import Link from "next/link";
import { FarmProfileFields } from "@/components/FarmProfileFields";
import { ActionForm, Field, SelectField } from "@/components/forms";
import { cardClass, labelClass, linkClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { weekdayName } from "@/lib/dates";
import { FARM_STATUS_LABELS } from "@/lib/farm-profile";
import { ROLE_LABELS, formatDate } from "@/lib/format";
import { getFarmWithUsers } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { canManageAllUsers } from "@/server/permissions";
import { requireZmmcUser } from "@/server/session";
import { addFarmUserAction, setFarmStatusAction, setFsaApprovalAction, updateFarmProfileAdminAction, viewAsFarmAction } from "../../../actions";

export const metadata: Metadata = { title: "Farm" };

const STATUSES = (Object.keys(FARM_STATUS_LABELS) as (keyof typeof FARM_STATUS_LABELS)[]).map((value) => ({
  value,
  label: FARM_STATUS_LABELS[value],
}));
const ROLES = [
  { value: "farm_staff", label: "Farm staff" },
  { value: "farm_owner", label: "Farm owner" },
];

export default async function AdminFarmPage({
  params,
  searchParams,
}: {
  params: Promise<{ farmId: string }>;
  searchParams: Promise<{ created?: string; invite?: string }>;
}) {
  const user = await requireZmmcUser();
  const farmId = routeId((await params).farmId);
  const query = await searchParams;
  const { farm, users, profileMissing } = await orNotFound(getFarmWithUsers(getDb(), user, farmId));
  const isAdmin = canManageAllUsers(user);
  const address = [farm.addressLine1, farm.addressLine2, farm.town, farm.postcode].filter(Boolean).join(", ");

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href="/admin/farms" className={linkClass}>
            Farms
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">{farm.name}</h1>
        <p className="mt-1 text-muted">
          {FARM_STATUS_LABELS[farm.status]}
          {farm.territory ? ` · ${farm.territory}` : ""} · added {formatDate(farm.createdAt.toISOString().slice(0, 10))}
        </p>
      </div>

      {query.created ? (
        <p role="status" className="rounded-md border border-teal/30 bg-cream-50 px-3 py-2">
          Farm added.{" "}
          {query.invite === "failed"
            ? "The invitation email failed: the owner can still sign in at the login page with their email."
            : "The owner can now sign in with their email."}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-4">
        <form action={viewAsFarmAction}>
          <input type="hidden" name="farmId" value={farm.id} />
          <button type="submit" className={primaryButtonClass}>
            View as farmer portal
          </button>
        </form>
        <Link href={`/admin/fees/${farm.id}`} className={linkClass}>
          Franchise fees
        </Link>
        <Link href={`/admin/pnl/${farm.id}`} className={linkClass}>
          P&amp;L
        </Link>
      </div>

      <section aria-labelledby="details" className={cardClass}>
        <h2 id="details" className="mb-3 font-serif text-2xl font-semibold text-teal">
          Farm details
        </h2>
        {profileMissing.length ? (
          <p className="mb-3 text-gold-700">
            Waiting for the owner to fill in: {profileMissing.join(", ").toLowerCase()}. They are asked when they first
            sign in.
          </p>
        ) : null}
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Item label="Contact" value={farm.contactName} />
          <Item label="Phone" value={farm.contactPhone} />
          <Item label="Email" value={farm.contactEmail} />
          <Item label="Address" value={address || null} />
          <Item label="Slaughter day" value={weekdayName(farm.slaughterWeekday)} />
          <Item label="FSA approval" value={farm.fsaApprovalNumber ?? "Not approved"} />
        </dl>
        <details className="mt-4">
          <summary className="min-h-11 cursor-pointer py-2 text-base font-medium text-teal">Edit details</summary>
          <div className="mt-3">
            <ActionForm action={updateFarmProfileAdminAction} submitLabel="Save details" submitClassName={secondaryButtonClass} className="space-y-4">
              <input type="hidden" name="farmId" value={farm.id} />
              <FarmProfileFields farm={farm} />
            </ActionForm>
          </div>
        </details>
      </section>

      <section aria-labelledby="people">
        <h2 id="people" className="font-serif text-2xl font-semibold text-teal">
          People
        </h2>
        <ul className="mt-3 divide-y divide-teal/10 rounded-lg border border-teal/15">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-baseline justify-between gap-2 p-3">
              <span>
                <span className="font-medium">{u.name ?? "Not signed in yet"}</span>
                <span className="block text-sm text-muted">{u.email}</span>
              </span>
              <span className="text-sm text-muted">
                {ROLE_LABELS[u.role]}
                {u.disabledAt ? " · disabled" : ""}
              </span>
            </li>
          ))}
          {users.length === 0 ? <li className="p-3 text-muted">No users yet.</li> : null}
        </ul>
        {isAdmin ? (
          <details className={`${cardClass} mt-3`}>
            <summary className="min-h-11 cursor-pointer py-2 text-base font-medium text-teal">Add a person</summary>
            <div className="mt-3">
              <ActionForm action={addFarmUserAction} submitLabel="Add person" submitClassName={secondaryButtonClass} className="space-y-4">
                <input type="hidden" name="farmId" value={farm.id} />
                <Field label="Email" name="email" id="new-email" type="email" required autoComplete="off" />
                <Field label="Name (optional)" name="name" id="new-name" maxLength={120} />
                <SelectField label="Role" name="role" options={ROLES} defaultValue="farm_staff" />
                <label className={`${labelClass} flex min-h-11 items-center gap-3`}>
                  <input type="checkbox" name="sendInvite" defaultChecked className="size-5 accent-teal" />
                  Email them an invitation now
                </label>
              </ActionForm>
            </div>
          </details>
        ) : null}
      </section>

      {isAdmin ? (
        <section aria-labelledby="fsa" className={cardClass}>
          <h2 id="fsa" className="mb-1 font-serif text-2xl font-semibold text-teal">
            FSA approved site
          </h2>
          <p className="mb-3 text-sm text-muted">
            Enter the number once the FSA has approved this site. Only then can Slaughter Assist take birds from other farms here. The farm can see this but cannot change it.
          </p>
          <ActionForm action={setFsaApprovalAction} submitLabel="Save approval" submitClassName={secondaryButtonClass} className="space-y-4">
            <input type="hidden" name="farmId" value={farm.id} />
            <Field label="FSA approval number" name="approvalNumber" defaultValue={farm.fsaApprovalNumber ?? ""} maxLength={20} autoComplete="off" hint="Leave empty if the site is not approved." />
          </ActionForm>
        </section>
      ) : null}

      {isAdmin ? (
        <section aria-labelledby="status" className={cardClass}>
          <h2 id="status" className="mb-3 font-serif text-2xl font-semibold text-teal">
            Status
          </h2>
          <ActionForm action={setFarmStatusAction} submitLabel="Save status" submitClassName={secondaryButtonClass} className="space-y-4">
            <input type="hidden" name="farmId" value={farm.id} />
            <SelectField label="Farm status" name="status" options={STATUSES} defaultValue={farm.status} />
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}

function Item({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium text-ink">{value ?? "Not given yet"}</dd>
    </div>
  );
}
