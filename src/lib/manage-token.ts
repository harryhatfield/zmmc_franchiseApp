import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Discovery Day manage links. The token is the booking id plus a signature made with the server's
 * secret, so the database holds nothing that opens a booking: someone who could read the database
 * still cannot act on a booking without the secret. Links can be rebuilt at any time for reminder
 * and offer emails. Changing the secret (AUTH_SECRET) makes every earlier link stop working.
 *
 * Format: 22 characters of booking id, then a 43 character signature, all base64url (65 in total).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{65}$/;

function signature(bookingId: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(`discovery-manage:${bookingId.toLowerCase()}`).digest();
}

export function manageTokenFor(bookingId: string, secret: string): string {
  if (!UUID.test(bookingId)) throw new Error("Not a booking id.");
  if (!secret) throw new Error("No secret to sign the manage link with.");
  const id = Buffer.from(bookingId.replace(/-/g, ""), "hex").toString("base64url");
  return `${id}${signature(bookingId, secret).toString("base64url")}`;
}

/** The booking id a token was made for, or null if it is malformed or the signature is wrong. */
export function bookingIdFromManageToken(token: unknown, secret: string): string | null {
  if (typeof token !== "string" || !TOKEN.test(token) || !secret) return null;
  const idBytes = Buffer.from(token.slice(0, 22), "base64url");
  if (idBytes.length !== 16) return null;
  const hex = idBytes.toString("hex");
  const bookingId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const given = Buffer.from(token.slice(22), "base64url");
  const expected = signature(bookingId, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  // Reject non-canonical encodings so each booking has exactly one valid link.
  return manageTokenFor(bookingId, secret) === token ? bookingId : null;
}
