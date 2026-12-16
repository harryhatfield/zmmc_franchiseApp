import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Check your inbox" };

export default function CheckEmailPage() {
  return (
    <>
      <h1 className="mb-2 font-serif text-3xl font-semibold text-teal">Check your inbox</h1>
      <p className="mb-4 text-ink">
        If that email address has an account, a sign in link is on its way. It expires in 24 hours.
      </p>
      <p className="mb-6 text-sm text-muted">
        No email after a few minutes? Check your spam folder, or ask ZMMC to confirm your account.
      </p>
      <Link href="/login" className="text-sm font-medium text-teal underline underline-offset-4">
        Use a different email
      </Link>
    </>
  );
}
