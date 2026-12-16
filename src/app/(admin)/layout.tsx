import { AppShell } from "@/components/AppShell";
import { emailNewFeeStatements } from "@/server/fee-emails";
import { requireZmmcUser } from "@/server/session";

const NAV = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/farms", label: "Farms" },
  { href: "/admin/fees", label: "Fees" },
  { href: "/admin/tickets", label: "Tickets" },
  { href: "/admin/library", label: "Library" },
  { href: "/admin/discovery", label: "Discovery Days" },
  { href: "/admin/settings", label: "Settings" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireZmmcUser();
  emailNewFeeStatements();
  return (
    <AppShell user={user} nav={NAV}>
      {children}
    </AppShell>
  );
}
