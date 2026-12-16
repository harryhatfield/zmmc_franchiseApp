import Link from "next/link";
import { signOut } from "@/auth";
import { Roundel, Wordmark } from "@/components/Wordmark";
import { ROLE_LABELS } from "@/lib/format";
import type { SessionUser } from "@/server/session";

/** `short` is used on the phone bottom bar, where space is tight. */
export type NavItem = { href: string; label: string; short?: string };

async function signOutAction() {
  "use server";
  await signOut({ redirectTo: "/login" });
}

export function AppShell({
  user,
  farmName,
  nav,
  banner,
  children,
}: {
  user: SessionUser;
  farmName?: string | null;
  nav: NavItem[];
  /** Shown under the header, such as the ZMMC "viewing a farm" notice. */
  banner?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <header className="bg-teal text-cream">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="flex min-w-0 items-center gap-3">
            <Roundel />
            <span className="min-w-0">
              <Wordmark className="hidden truncate text-xl sm:block" />
              <span className="block truncate text-base font-medium text-cream sm:hidden">{farmName ?? "ZMMC"}</span>
              <span className="block truncate text-xs text-cream/80">
                <span className="hidden sm:inline">{farmName ?? "ZMMC"} · </span>
                {ROLE_LABELS[user.role]}
              </span>
            </span>
          </Link>
          <form action={signOutAction}>
            <button
              type="submit"
              className="min-h-11 shrink-0 whitespace-nowrap rounded-md border border-gold/60 px-3 text-sm font-medium text-cream hover:bg-teal-700"
            >
              Sign out
            </button>
          </form>
        </div>
        <nav aria-label="Main" className="hidden border-t border-white/10 sm:block">
          <ul className="mx-auto flex max-w-5xl gap-1 px-4">
            {nav.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="inline-block px-3 py-3 text-sm font-medium text-cream hover:text-gold">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      {banner}

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-24 sm:pb-6">{children}</main>

      {/* Mobile navigation: fixed to the bottom, large touch targets. */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 border-t border-teal/15 bg-white sm:hidden">
        <ul className="flex overflow-x-auto">
          {nav.map((item) => (
            <li key={item.href} className="min-w-fit flex-1">
              <Link
                href={item.href}
                className="flex min-h-14 items-center justify-center whitespace-nowrap px-1.5 text-[13px] font-semibold text-teal"
              >
                {item.short ?? item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export function SignedInAs({ user, farmName }: { user: SessionUser; farmName?: string | null }) {
  return (
    <dl className="grid gap-3 rounded-lg border border-teal/15 bg-cream-50 p-4 text-sm sm:grid-cols-3">
      <div>
        <dt className="text-muted">Signed in as</dt>
        <dd className="font-medium break-all text-ink">{user.email}</dd>
      </div>
      <div>
        <dt className="text-muted">Role</dt>
        <dd className="font-medium text-ink">{ROLE_LABELS[user.role]}</dd>
      </div>
      <div>
        <dt className="text-muted">Farm</dt>
        <dd className="font-medium text-ink">{farmName ?? "All farms (ZMMC)"}</dd>
      </div>
    </dl>
  );
}
