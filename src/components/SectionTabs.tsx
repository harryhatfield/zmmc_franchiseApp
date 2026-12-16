import Link from "next/link";

type Tab = { href: string; label: string; money?: boolean };

const SECTIONS = {
  processing: [
    { href: "/slaughter", label: "Slaughter" },
    { href: "/packaging", label: "Packing" },
  ],
  sales: [
    { href: "/orders", label: "Customer orders" },
    { href: "/sales/customers", label: "Customers", money: true },
    { href: "/sales/prices", label: "Prices and invoicing", money: true },
    { href: "/sales/pipeline", label: "Pipeline", money: true },
    { href: "/fees", label: "Fees", money: true },
    { href: "/pnl", label: "P&L", money: true },
  ],
  support: [
    { href: "/tickets", label: "Tickets" },
    { href: "/library", label: "Library" },
  ],
} satisfies Record<string, Tab[]>;

const LABELS: Record<keyof typeof SECTIONS, string> = { processing: "Processing", sales: "Sales", support: "Support" };

/**
 * The tabs within a main section (Processing, Sales, Support), shown at the top of each of its pages.
 * Farm staff only see the tabs without money in them.
 */
/** `money`: whether the user can see prices and money (canViewFinancials). */
export function SectionTabs({ section, current, money }: { section: keyof typeof SECTIONS; current: string; money: boolean }) {
  const tabs = (SECTIONS[section] as Tab[]).filter((t) => money || !t.money);
  if (tabs.length < 2) return null;
  return (
    <nav aria-label={LABELS[section]} className="border-b border-teal/15">
      <ul className="-ml-3 flex flex-wrap gap-x-1">
        {tabs.map((t) => {
          const on = t.href === current;
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={`inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium ${
                  on ? "border-gold text-teal" : "border-transparent text-muted hover:text-teal"
                }`}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
