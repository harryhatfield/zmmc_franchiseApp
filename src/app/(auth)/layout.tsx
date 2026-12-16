import { Lockup } from "@/components/Wordmark";
import { DISCOVERY } from "@/lib/discovery";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-teal">
      <header className="px-6 pt-10 pb-6 text-center">
        <Lockup />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-12">
        <div className="w-full max-w-sm rounded-lg bg-cream-50 p-6 shadow-lg sm:p-8">{children}</div>
      </main>
      {/* Says plainly whose site this is, with links to the main website: sign in pages with no owner look like phishing. */}
      <footer className="px-6 pb-8 text-center text-sm text-cream/85">
        <p>The franchisee platform of The Zero Miles Meat Company, for ZMMC staff and franchised farms.</p>
        <p className="mt-2">
          <a href={DISCOVERY.websiteUrl} className="underline underline-offset-4 hover:text-gold">
            thezeromilesmeatcompany.co.uk
          </a>
          <span aria-hidden="true"> · </span>
          <a href={DISCOVERY.privacyUrl} className="underline underline-offset-4 hover:text-gold">
            Privacy notice
          </a>
        </p>
      </footer>
    </div>
  );
}
