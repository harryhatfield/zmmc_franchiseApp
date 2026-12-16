import { z } from "zod";

/**
 * Server environment, validated with Zod.
 *
 * Validation runs at server start (see src/instrumentation.ts) so a missing
 * value fails fast with a clear message. Call `env()` anywhere on the server.
 */

const optional = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === "" ? undefined : v));

const schema = z
  .object({
    NEXT_PUBLIC_APP_URL: z.url(),
    APP_ENV: z.enum(["production", "staging", "development"]),

    DATABASE_URL: z.string().min(1),
    DATABASE_URL_UNPOOLED: optional,
    // "pg" (default, node-postgres over TCP) or "http" (Neon serverless driver over HTTPS).
    DATABASE_DRIVER: z.enum(["pg", "http"]).default("pg"),

    // Neon object storage (bucket "uploads"). Injected by `neon env pull` / `neon deploy`.
    AWS_ACCESS_KEY_ID: optional,
    AWS_SECRET_ACCESS_KEY: optional,
    AWS_ENDPOINT_URL_S3: optional,
    AWS_REGION: optional,

    AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters. Generate one with: npx auth secret"),
    AUTH_URL: z.url(),
    AUTH_TRUST_HOST: optional,

    RESEND_API_KEY: optional,
    EMAIL_FROM: z.string().min(3),
    EMAIL_REPLY_TO: z.email(),

    SEED_ADMIN_EMAILS: optional,
    SEED_OPS_EMAILS: optional,

    // Discovery Days booking site (book.thezeromilesmeatcompany.co.uk).
    // BOOK_PUBLIC_URL: the booking page's address, used in emails. Defaults to NEXT_PUBLIC_APP_URL + "/book".
    BOOK_PUBLIC_URL: optional.pipe(z.url().optional()),
    // BOOK_HOST: the host name that serves only the booking site, such as book.thezeromilesmeatcompany.co.uk.
    BOOK_HOST: optional,
    // Cloudflare Turnstile on the booking form. Both set: required. Unset: honeypot and timer only.
    TURNSTILE_SITE_KEY: optional,
    TURNSTILE_SECRET_KEY: optional,
    // Secret for the scheduled job route (/api/cron/discovery), sent as "Authorization: Bearer <secret>".
    CRON_SECRET: optional.pipe(z.string().min(24, "CRON_SECRET must be at least 24 characters.").optional()),

    XERO_CLIENT_ID: optional,
    XERO_CLIENT_SECRET: optional,
    XERO_REDIRECT_URI: optional,
  })
  .superRefine((value, ctx) => {
    if (value.APP_ENV !== "development" && !value.RESEND_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_API_KEY"],
        message: "RESEND_API_KEY is required outside development",
      });
    }
  });

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `  ${issue.path.join(".") || "(root)"}: ${issue.message}`,
    );
    throw new Error(
      `Invalid or missing environment variables:\n${lines.join("\n")}\n` +
        "Check .env.local (local) or the Hostinger environment settings (staging and production). " +
        "See .env.example for every key.",
    );
  }
  return result.data;
}

export function env(): Env {
  if (!cached) cached = parseEnv(process.env);
  return cached;
}
