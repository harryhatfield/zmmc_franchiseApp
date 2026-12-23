import { DrizzleAdapter } from "@auth/drizzle-adapter";
import NextAuth from "next-auth";
import Resend from "next-auth/providers/resend";
import { createElement } from "react";
import { getDb } from "@/db/client";
import { accounts, sessions, users, verificationTokens } from "@/db/schema";
import MagicLink from "@/emails/MagicLink";
import { env } from "@/lib/env";
import { sendEmail } from "@/lib/email/send";
import { confirmLinkFor } from "@/lib/sign-in-link";
import { findActiveUserByEmail } from "@/server/data/users";

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

// Config is built per request, so env and database are read at runtime, not during `next build`.
export const { handlers, auth, signIn, signOut } = NextAuth(() => {
  const config = env();
  const db = getDb();

  return {
    adapter: DrizzleAdapter(db, {
      usersTable: users,
      accountsTable: accounts,
      sessionsTable: sessions,
      verificationTokensTable: verificationTokens,
    }),
    secret: config.AUTH_SECRET,
    trustHost: true,
    session: { strategy: "database", maxAge: 30 * 24 * 60 * 60, updateAge: 24 * 60 * 60 },
    pages: {
      signIn: "/login",
      verifyRequest: "/login/check-email",
      error: "/login",
    },
    providers: [
      Resend({
        apiKey: config.RESEND_API_KEY ?? "development-console-only",
        from: config.EMAIL_FROM,
        maxAge: 24 * 60 * 60,
        normalizeIdentifier: normaliseEmail,
        async sendVerificationRequest({ identifier, url }) {
          // The email links to our confirm page, never straight to the token address. See lib/sign-in-link.ts.
          const link = confirmLinkFor(url);
          await sendEmail({
            to: identifier,
            subject: "Your ZMMC sign in link",
            react: createElement(MagicLink, { url: link, host: new URL(link).host }),
          });
        },
      }),
    ],
    callbacks: {
      // Invite only. No public sign up: an unknown or disabled email never gets a link or an account.
      // The login form already checks this and shows the same screen either way; this is the backstop.
      async signIn({ user, email }) {
        const address = user.email ? normaliseEmail(user.email) : null;
        if (!address) return false;
        const existing = await findActiveUserByEmail(db, address);
        if (!existing) return email?.verificationRequest ? "/login/check-email" : false;
        return true;
      },
      async session({ session, user }) {
        session.user.id = user.id;
        session.user.role = user.role;
        session.user.farmId = user.farmId ?? null;
        return session;
      },
    },
  };
});
