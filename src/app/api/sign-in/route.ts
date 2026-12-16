import { NextRequest, NextResponse } from "next/server";
import { handlers } from "@/auth";
import { env } from "@/lib/env";
import { callbackUrlFor, decodeSignInCode } from "@/lib/sign-in-link";

/**
 * The confirm page's Sign in button posts here. We hand the token to Auth.js on the server, so the
 * browser never opens the token address itself, and pass back its session cookie and redirect.
 */
export async function POST(request: NextRequest) {
  const origin = new URL(env().AUTH_URL).origin;
  const fail = (error: string) => NextResponse.redirect(new URL(`/login?error=${error}`, origin), 303);

  // Only our own confirm page may post here: stops another site signing someone in to the wrong account.
  if (request.headers.get("origin") !== origin) return fail("Verification");

  const form = await request.formData().catch(() => null);
  const payload = decodeSignInCode(form?.get("code"));
  if (!payload) return fail("Verification");

  const result = await handlers.GET(new NextRequest(callbackUrlFor(payload, origin)));
  const location = result.headers.get("location");
  if (!location) return fail("Verification");

  const headers = new Headers(result.headers);
  headers.set("location", new URL(location, origin).toString());
  headers.set("cache-control", "no-store");
  return new NextResponse(null, { status: 303, headers });
}
