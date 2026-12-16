import { z } from "zod";

/**
 * Sign in links in emails point at our own confirm page, not straight at the Auth.js callback.
 *
 * The callback address carries the email address and a one time token in plain view, which
 * browsers' phishing checks distrust, and email security scanners that open every link use the
 * token up before the person clicks. The confirm page only shows a button: the token is used
 * when the person presses it.
 */

const Payload = z.object({
  email: z.email().max(320),
  token: z.string().regex(/^[A-Za-z0-9_-]{16,256}$/),
});
export type SignInPayload = z.infer<typeof Payload>;

export function encodeSignInCode(payload: SignInPayload): string {
  return Buffer.from(`${payload.email}\n${payload.token}`, "utf8").toString("base64url");
}

export function decodeSignInCode(code: unknown): SignInPayload | null {
  if (typeof code !== "string" || code.length === 0 || code.length > 1024) return null;
  const [email, token, ...rest] = Buffer.from(code, "base64url").toString("utf8").split("\n");
  if (rest.length > 0) return null;
  const parsed = Payload.safeParse({ email, token });
  return parsed.success ? parsed.data : null;
}

/** Turns the Auth.js callback address into the confirm page address on the same site. */
export function confirmLinkFor(callbackUrl: string): string {
  const url = new URL(callbackUrl);
  const payload = decodeSignInCode(
    encodeSignInCode({ email: url.searchParams.get("email") ?? "", token: url.searchParams.get("token") ?? "" }),
  );
  if (!payload) throw new Error("Sign in link is missing its email or token.");
  return new URL(`/login/confirm?code=${encodeSignInCode(payload)}`, url.origin).toString();
}

/** The Auth.js callback address for a payload, on the given site. Used only on the server. */
export function callbackUrlFor(payload: SignInPayload, origin: string): string {
  const url = new URL("/api/auth/callback/resend", origin);
  url.searchParams.set("callbackUrl", new URL("/", origin).toString());
  url.searchParams.set("token", payload.token);
  url.searchParams.set("email", payload.email);
  return url.toString();
}
