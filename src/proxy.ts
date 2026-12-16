import { NextResponse, type NextRequest } from "next/server";

/**
 * Cheap first gate: no session cookie means no access to app pages.
 * Real checks (valid session, role, farm) happen in the route group layouts
 * and in the data access layer, which read the session from the database.
 *
 * It also serves the Discovery Day booking site on its own host name
 * (BOOK_HOST, book.thezeromilesmeatcompany.co.uk in production): that host
 * shows only the booking pages, at / and /manage/..., and nothing of the app.
 */
const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

/** Paths the booking host serves as they are: its API, images and icons. */
const BOOK_HOST_FILES = /^\/(api\/book(\/.*)?|discovery\/.+|brand\/.+|_next\/.+|favicon\.ico|icon\.png|apple-icon\.png|manifest\.webmanifest|robots\.txt)$/;

function hostOf(request: NextRequest): string {
  return (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
}

/**
 * A redirect within the same host. Built from the Host header the visitor sent (and the
 * protocol the proxy in front reports), not from how the server sees its own address, which
 * behind Hostinger can differ. Next.js refuses relative Location headers here.
 */
function redirectHere(request: NextRequest, path: string, status: 307 | 308): NextResponse {
  const host = request.headers.get("host") ?? request.nextUrl.host;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || request.nextUrl.protocol.replace(":", "");
  return NextResponse.redirect(new URL(path, `${proto}://${host}`), status);
}

function bookHostResponse(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (BOOK_HOST_FILES.test(pathname)) return NextResponse.next();

  // Old style /book links on the booking host: send them to the short address.
  if (pathname === "/book" || pathname.startsWith("/book/")) {
    return redirectHere(request, (pathname.slice("/book".length) || "/") + request.nextUrl.search, 308);
  }

  if (pathname === "/" || /^\/manage\/[^/]+$/.test(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = pathname === "/" ? "/book" : `/book${pathname}`;
    return NextResponse.rewrite(url);
  }

  // Anything else (the login page, the dashboard, the admin) is not on this host.
  return redirectHere(request, "/", 307);
}

export function proxy(request: NextRequest) {
  const bookHost = process.env.BOOK_HOST?.trim().toLowerCase();
  if (bookHost && hostOf(request) === bookHost) return bookHostResponse(request);

  const { pathname } = request.nextUrl;

  // With a booking host set (production), the app host sends booking links there.
  if (bookHost && (pathname === "/book" || pathname.startsWith("/book/"))) {
    const url = request.nextUrl.clone();
    url.host = bookHost;
    url.port = "";
    url.protocol = "https:";
    url.pathname = pathname.slice("/book".length) || "/";
    return NextResponse.redirect(url, 308);
  }

  if (pathname.startsWith("/dashboard") || pathname.startsWith("/admin")) {
    const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
    if (!hasSession) return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Every page and route, so the booking host can be kept to the booking site.
  // Static build files are skipped: they carry no app data.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
