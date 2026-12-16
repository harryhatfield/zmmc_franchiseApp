import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, Field } from "@/components/forms";
import { cardClass, labelClass, linkClass } from "@/components/ui";
import { canManageAllUsers } from "@/server/permissions";
import { requireZmmcUser } from "@/server/session";
import { createFarmAction } from "../../../actions";

export const metadata: Metadata = { title: "Add a farm" };

export default async function NewFarmPage() {
  const user = await requireZmmcUser();
  if (!canManageAllUsers(user)) redirect("/admin/farms");
  return (
    <div className="space-y-6">
      <p className="text-sm">
        <Link href="/admin/farms" className={linkClass}>
          Farms
        </Link>
      </p>
      <h1 className="font-serif text-3xl font-semibold text-teal">Add a farm</h1>
      <section className={cardClass}>
        <p className="mb-4 text-sm text-muted">
          Enter the farm name and the owner&apos;s email. The owner signs in with that email and fills in their name and the
          farm&apos;s contact details and address the first time.
        </p>
        <ActionForm action={createFarmAction} submitLabel="Add farm" className="space-y-4">
          <Field label="Farm name" name="name" required maxLength={120} />
          <Field label="Owner's email" name="ownerEmail" type="email" required autoComplete="off" />
          <Field label="Owner's name (optional)" name="ownerName" maxLength={120} />
          <Field label="Territory (optional)" name="territory" maxLength={120} hint="For example the county or area the farm serves." />
          <label className={`${labelClass} flex min-h-11 items-center gap-3`}>
            <input type="checkbox" name="sendInvite" defaultChecked className="size-5 accent-teal" />
            Email the owner an invitation now
          </label>
        </ActionForm>
      </section>
    </div>
  );
}
