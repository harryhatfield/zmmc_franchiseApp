import type { Metadata } from "next";
import { SignedInAs } from "@/components/AppShell";
import { getDb } from "@/db/client";
import { listFarms } from "@/server/data/farms";
import { requireZmmcUser } from "@/server/session";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage() {
  const user = await requireZmmcUser();
  const farms = await listFarms(getDb(), user);

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-semibold text-teal">Admin</h1>
      <SignedInAs user={user} />
      <section aria-labelledby="farms-heading">
        <h2 id="farms-heading" className="mb-3 text-lg font-semibold text-ink">
          Farms ({farms.length})
        </h2>
        <ul className="divide-y divide-teal/10 rounded-lg border border-teal/15">
          {farms.map((farm) => (
            <li key={farm.id} className="flex items-center justify-between px-4 py-3">
              <span className="font-medium">{farm.name}</span>
              <span className="text-sm text-muted capitalize">{farm.status}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
