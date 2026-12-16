import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/** Submissions sooner than this after the page loaded are dropped silently (spec section 4). */
export const MIN_FILL_MS = 4000;
/** A form token older than this is stale: the farmer reloads the page. */
const MAX_AGE_MS = 24 * 3_600_000;

function sign(issuedAt: number): string {
  return createHmac("sha256", env().AUTH_SECRET).update(`discovery-form:${issuedAt}`).digest("base64url");
}

/** A signed page-load time, rendered into the form so the 4 second rule cannot be faked. */
export function formToken(now = Date.now()): string {
  return `${now}.${sign(now)}`;
}

export type FormTokenCheck = "ok" | "too_fast" | "invalid";

export function checkFormToken(token: string, now = Date.now()): FormTokenCheck {
  const [ts, mac] = token.split(".");
  const issuedAt = Number(ts);
  if (!Number.isSafeInteger(issuedAt) || !mac) return "invalid";
  const expected = Buffer.from(sign(issuedAt));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "invalid";
  const age = now - issuedAt;
  if (age < MIN_FILL_MS) return "too_fast";
  if (age > MAX_AGE_MS) return "invalid";
  return "ok";
}

/** Turnstile runs only when both keys are set ("build it now, keys later"). */
export function turnstileSiteKey(): string | null {
  const e = env();
  return e.TURNSTILE_SITE_KEY && e.TURNSTILE_SECRET_KEY ? e.TURNSTILE_SITE_KEY : null;
}

/** Check a Turnstile token with Cloudflare. True when Turnstile is off. */
export async function verifyTurnstile(token: string | undefined, ip: string | null): Promise<boolean> {
  const e = env();
  if (!e.TURNSTILE_SITE_KEY || !e.TURNSTILE_SECRET_KEY) return true;
  if (!token) return false;
  const body = new URLSearchParams({ secret: e.TURNSTILE_SECRET_KEY, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch (error) {
    console.error("Turnstile check failed", error);
    return false;
  }
}
