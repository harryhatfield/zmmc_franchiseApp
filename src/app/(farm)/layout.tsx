import { AppShell } from "@/components/AppShell";
import { getDb } from "@/db/client";
import { getFarm } from "@/server/data/farms";
import { requireFarmUser } from "@/server/session";

const NAV = [{ href: "/dashboard", label: "Dashboard" }];

export default async function FarmLayout({ children }: { children: React.ReactNode }) {
  const user = await requireFarmUser();
  const farm = await getFarm(getDb(), user, user.farmId);
  return (
    <AppShell user={user} farmName={farm.name} nav={NAV}>
      {children}
    </AppShell>
  );
}
