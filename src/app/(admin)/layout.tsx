import { AppShell } from "@/components/AppShell";
import { requireZmmcUser } from "@/server/session";

const NAV = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/farms", label: "Farms" },
  { href: "/admin/fees", label: "Fees" },
  { href: "/admin/tickets", label: "Tickets" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireZmmcUser();
  return (
    <AppShell user={user} nav={NAV}>
      {children}
    </AppShell>
  );
}
