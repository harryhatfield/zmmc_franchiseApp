import "server-only";
import { env } from "@/lib/env";

/** The booking page's address: https://book.thezeromilesmeatcompany.co.uk, or the app's /book outside production. */
export function bookUrl(): string {
  const config = env();
  return (config.BOOK_PUBLIC_URL ?? `${config.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/book`).replace(/\/$/, "");
}

/** A farmer's private manage link. */
export function manageUrl(token: string): string {
  return `${bookUrl()}/manage/${token}`;
}

/** A booking's page in the admin, on the app's host (ZMMC sign in needed). */
export function adminBookingUrl(bookingId: string): string {
  return `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/admin/discovery/${bookingId}`;
}

/** An absolute address for a public file, on the booking site's host. */
export function assetUrl(path: string): string {
  return new URL(path, `${bookUrl()}/`).toString();
}

/**
 * The path prefix for links inside the booking site: "" on the booking host
 * (book.thezeromilesmeatcompany.co.uk/manage/...), "/book" on the app host.
 */
export async function bookBase(): Promise<string> {
  const { headers } = await import("next/headers");
  const host = (await headers()).get("host")?.split(":")[0]?.toLowerCase();
  const bookHost = env().BOOK_HOST?.toLowerCase();
  return bookHost && host === bookHost ? "" : "/book";
}
