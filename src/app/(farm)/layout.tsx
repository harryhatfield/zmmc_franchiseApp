import { AppShell, type NavItem } from "@/components/AppShell";
import { getDb } from "@/db/client";
import { getFarm } from "@/server/data/farms";
import { requireFarmUser } from "@/server/session";

export default async function FarmLayout({ children }: { children: React.ReactNode }) {
  const user = await requireFarmUser();
  const farm = await getFarm(getDb(), user, user.farmId);
  const nav: NavItem[] = [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/seasons", label: "Seasons" },
    { href: "/settings", label: "Settings" },
  ];
  return (
    <AppShell user={user} farmName={farm.name} nav={nav}>
      {children}
    </AppShell>
  );
}
