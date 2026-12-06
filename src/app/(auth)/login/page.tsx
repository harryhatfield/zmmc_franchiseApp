import type { Metadata } from "next";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  Verification: "That sign in link has expired or has already been used. Request a new one.",
  AccessDenied: "Your account does not have access. Contact ZMMC if you think this is wrong.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const message = error ? (ERRORS[error] ?? "Something went wrong signing in. Try again.") : null;

  return (
    <>
      <h1 className="mb-2 font-serif text-3xl font-semibold text-teal">Sign in</h1>
      <p className="mb-6 text-sm text-muted">Enter your email and we will send you a link to sign in.</p>
      {message ? (
        <p role="alert" className="mb-4 rounded-md border border-red-800/30 bg-red-50 p-3 text-sm text-red-900">
          {message}
        </p>
      ) : null}
      <LoginForm />
    </>
  );
}
