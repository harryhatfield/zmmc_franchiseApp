import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

const BOOK = "book.thezeromilesmeatcompany.co.uk";

function call(url: string, cookie?: string) {
  const headers = new Headers({ host: new URL(url).host });
  if (cookie) headers.set("cookie", cookie);
  return proxy(new NextRequest(url, { headers }));
}

const rewrite = (r: Response) => r.headers.get("x-middleware-rewrite");
const location = (r: Response) => r.headers.get("location");

afterEach(() => vi.unstubAllEnvs());

describe("proxy on the booking host", () => {
  it("serves the booking page at / and the manage page at /manage/:token", () => {
    vi.stubEnv("BOOK_HOST", BOOK);
    expect(new URL(rewrite(call(`https://${BOOK}/`))!).pathname).toBe("/book");
    expect(new URL(rewrite(call(`https://${BOOK}/manage/abc123`))!).pathname).toBe("/book/manage/abc123");
  });

  it("lets its API, images and icons through untouched", () => {
    vi.stubEnv("BOOK_HOST", BOOK);
    for (const path of ["/api/book", "/api/book/manage", "/discovery/hero.mp4", "/brand/roundel-gold.png", "/favicon.ico"]) {
      const r = call(`https://${BOOK}${path}`);
      expect(rewrite(r), path).toBeNull();
      expect(location(r), path).toBeNull();
    }
  });

  it("keeps the app off the booking host", () => {
    vi.stubEnv("BOOK_HOST", BOOK);
    for (const path of ["/login", "/admin/discovery", "/dashboard", "/api/cron/discovery", "/api/health"]) {
      expect(location(call(`https://${BOOK}${path}`)), path).toBe(`https://${BOOK}/`);
    }
  });

  it("redirects to the host and protocol the visitor used, not the server's own address", () => {
    vi.stubEnv("BOOK_HOST", BOOK);
    const headers = new Headers({ host: BOOK, "x-forwarded-proto": "https" });
    const r = proxy(new NextRequest("http://localhost:3000/login", { headers }));
    expect(location(r)).toBe(`https://${BOOK}/`);
  });

  it("sends old /book links to the short address", () => {
    vi.stubEnv("BOOK_HOST", BOOK);
    expect(location(call(`https://${BOOK}/book/manage/abc123`))).toBe(`https://${BOOK}/manage/abc123`);
  });
});

describe("proxy on the app host", () => {
  it("sends /book to the booking host once one is set", () => {
    vi.stubEnv("BOOK_HOST", BOOK);
    expect(location(call("https://app.zmmc.co.uk/book"))).toBe(`https://${BOOK}/`);
    expect(location(call("https://app.zmmc.co.uk/book/manage/abc123"))).toBe(`https://${BOOK}/manage/abc123`);
  });

  it("serves /book itself when no booking host is set (staging)", () => {
    vi.stubEnv("BOOK_HOST", "");
    const r = call("https://staging.zmmc.co.uk/book");
    expect(location(r)).toBeNull();
    expect(rewrite(r)).toBeNull();
  });

  it("still sends signed out visitors from the app pages to the login page", () => {
    vi.stubEnv("BOOK_HOST", BOOK);
    expect(location(call("https://app.zmmc.co.uk/admin"))).toBe("https://app.zmmc.co.uk/login");
    expect(location(call("https://app.zmmc.co.uk/dashboard/batches"))).toBe("https://app.zmmc.co.uk/login");
    expect(location(call("https://app.zmmc.co.uk/admin", "authjs.session-token=x"))).toBeNull();
    expect(location(call("https://app.zmmc.co.uk/login"))).toBeNull();
  });
});
