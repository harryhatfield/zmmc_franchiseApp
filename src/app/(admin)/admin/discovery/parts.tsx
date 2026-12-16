import Link from "next/link";
import { STATUS_LABELS, type DiscoveryStatus } from "@/lib/discovery";

const PILL: Record<DiscoveryStatus, string> = {
  confirmed: "bg-green-100 text-green-900",
  waitlist: "bg-gold/25 text-ink",
  offered: "bg-gold/25 text-ink",
  cancelled: "bg-red-100 text-red-900",
};

export function StatusPill({ status }: { status: DiscoveryStatus }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-sm font-semibold ${PILL[status]}`}>{STATUS_LABELS[status]}</span>;
}

const TABS = [
  { href: "/admin/discovery", label: "Bookings" },
  { href: "/admin/discovery/nda", label: "NDA queue" },
  { href: "/admin/discovery/email", label: "Email waiting list" },
  { href: "/admin/discovery/days", label: "Dates" },
];

/** Tabs across the Discovery Days admin pages. */
export function DiscoveryTabs({ current, ndaCount }: { current: string; ndaCount?: number }) {
  return (
    <nav aria-label="Discovery Days" className="flex flex-wrap gap-2 border-b border-teal/15 pb-3">
      {TABS.map((t) => {
        const label = t.href.endsWith("/nda") && ndaCount ? `${t.label} (${ndaCount})` : t.label;
        return t.href === current ? (
          <span key={t.href} aria-current="page" className="rounded-md bg-teal px-3 py-2 text-sm font-semibold text-cream">
            {label}
          </span>
        ) : (
          <Link key={t.href} href={t.href} className="rounded-md border border-teal/20 px-3 py-2 text-sm font-medium text-teal hover:bg-cream-50">
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function PageHead({ title, intro }: { title: string; intro?: React.ReactNode }) {
  return (
    <div>
      <h1 className="font-serif text-3xl font-semibold text-teal">{title}</h1>
      {intro ? <p className="mt-1 text-muted">{intro}</p> : null}
    </div>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-md border border-teal/20 bg-cream-50 px-3 py-2 text-sm text-ink">
      {children}
    </p>
  );
}
