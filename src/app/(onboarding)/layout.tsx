import { Lockup } from "@/components/Wordmark";

export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-teal">
      <header className="px-6 pt-8 pb-6 text-center">
        <Lockup />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-12">
        <div className="w-full max-w-lg rounded-lg bg-cream-50 p-6 shadow-lg sm:p-8">{children}</div>
      </main>
    </div>
  );
}
