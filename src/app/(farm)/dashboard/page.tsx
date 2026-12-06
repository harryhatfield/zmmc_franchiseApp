import type { Metadata } from "next";
import { SignedInAs } from "@/components/AppShell";
import { getDb } from "@/db/client";
import { getFarm } from "@/server/data/farms";
import { requireFarmUser } from "@/server/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requireFarmUser();
  const farm = await getFarm(getDb(), user, user.farmId);

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-semibold text-teal">{farm.name}</h1>
      <SignedInAs user={user} farmName={farm.name} />
      <p className="text-muted">Seasons, batches and daily mortality will appear here.</p>
    </div>
  );
}
