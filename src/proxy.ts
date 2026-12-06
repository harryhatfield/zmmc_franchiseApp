import { NextResponse, type NextRequest } from "next/server";

/**
 * Cheap first gate: no session cookie means no access to app pages.
 * Real checks (valid session, role, farm) happen in the route group layouts
 * and in the data access layer, which read the session from the database.
 */
const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

export function proxy(request: NextRequest) {
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (!hasSession) {
    const url = new URL("/login", request.url);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*"],
};
