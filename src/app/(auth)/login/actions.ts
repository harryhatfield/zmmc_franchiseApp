"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { normaliseEmail, signIn } from "@/auth";
import { getDb } from "@/db/client";
import { clientIp } from "@/lib/request";
import { findActiveUserByEmail } from "@/server/data/users";
import { LIMITS, withinLimit } from "@/server/rate-limit";

const schema = z.object({
  email: z.email("Enter a valid email address.").transform(normaliseEmail),
});

export type LoginState = { error?: string };

export async function requestLoginLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = schema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Enter a valid email address." };

  // Limits apply before the account lookup, so known and unknown addresses are treated the same.
  const db = getDb();
  const ip = clientIp(await headers());
  const ipOk = await withinLimit(db, LIMITS.loginPerIp, ip);
  const emailOk = await withinLimit(db, LIMITS.loginPerEmail, parsed.data.email);
  if (!ipOk || !emailOk) return { error: "Too many sign in links have been requested. Wait 15 minutes and try again." };

  const user = await findActiveUserByEmail(db, parsed.data.email);
  if (!user) {
    // Same screen as a real request, and no email, so the form does not reveal who has an account.
    redirect("/login/check-email");
  }

  // Sends the magic link. Redirect ourselves, so known and unknown emails take the same path
  // (Auth.js would otherwise bounce through /api/auth/verify-request first).
  await signIn("resend", { email: parsed.data.email, redirectTo: "/", redirect: false });
  redirect("/login/check-email");
}
