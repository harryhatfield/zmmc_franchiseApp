"use client";

import { useActionState } from "react";
import { type LoginState, requestLoginLink } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(requestLoginLink, {});

  return (
    <form action={action} className="space-y-4" noValidate>
      <div>
        <label htmlFor="email" className="mb-1 block text-sm font-medium text-ink">
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? "email-error" : undefined}
          className="block w-full rounded-md border border-muted/40 bg-white px-3 py-3 text-base text-ink focus:border-teal focus:outline-none"
        />
        {state.error ? (
          <p id="email-error" role="alert" className="mt-2 text-sm text-red-800">
            {state.error}
          </p>
        ) : null}
      </div>
      <button
        type="submit"
        disabled={pending}
        className="flex min-h-12 w-full items-center justify-center rounded-md bg-teal px-4 py-3 text-base font-semibold text-cream hover:bg-teal-700 disabled:opacity-70"
      >
        {pending ? "Sending link" : "Email me a sign in link"}
      </button>
    </form>
  );
}
