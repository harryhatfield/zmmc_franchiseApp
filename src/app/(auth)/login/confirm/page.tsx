import type { Metadata } from "next";
import Link from "next/link";
import { decodeSignInCode } from "@/lib/sign-in-link";

export const metadata: Metadata = { title: "Sign in to ZMMC", robots: { index: false, follow: false } };

// Opening this page does nothing on its own, so email scanners that open links cannot use the token up.
export default async function ConfirmSignInPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  const payload = decodeSignInCode(code);

  if (!payload) {
    return (
      <>
        <h1 className="mb-2 font-serif text-3xl font-semibold text-teal">Link not recognised</h1>
        <p className="mb-6 text-ink">This sign in link is incomplete. Request a new one.</p>
        <Link href="/login" className="text-sm font-medium text-teal underline underline-offset-4">
          Back to sign in
        </Link>
      </>
    );
  }

  return (
    <>
      <h1 className="mb-2 font-serif text-3xl font-semibold text-teal">Sign in to ZMMC</h1>
      <p className="mb-6 text-ink">
        Signing in as <span className="font-semibold break-all">{payload.email}</span>.
      </p>
      <form method="post" action="/api/sign-in">
        <input type="hidden" name="code" value={code} />
        <button
          type="submit"
          className="flex min-h-12 w-full items-center justify-center rounded-md bg-teal px-4 py-3 text-base font-semibold text-cream hover:bg-teal-700"
        >
          Sign in
        </button>
      </form>
      <p className="mt-6 text-sm text-muted">
        Not you? <Link href="/login" className="font-medium text-teal underline underline-offset-4">Use a different email</Link>
      </p>
    </>
  );
}
