/** Visitor IP. Cloudflare sets CF-Connecting-IP; fall back to the first X-Forwarded-For entry. */
export function clientIp(headers: Headers): string | null {
  return (
    headers.get("cf-connecting-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    headers.get("x-real-ip") ??
    null
  );
}
