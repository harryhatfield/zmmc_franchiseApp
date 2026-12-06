import { Wordmark } from "@/components/Wordmark";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-teal">
      <header className="px-6 pt-10 pb-6 text-center">
        <Wordmark className="text-2xl sm:text-3xl" />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-12">
        <div className="w-full max-w-sm rounded-lg bg-cream-50 p-6 shadow-lg sm:p-8">{children}</div>
      </main>
    </div>
  );
}
