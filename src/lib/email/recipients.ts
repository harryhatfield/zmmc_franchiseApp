/**
 * Staging works on made-up slaughter days but holds the farms' real sign in addresses, so its
 * emails go only to ZMMC's own mailboxes. Everywhere else, every address is allowed.
 */
export const STAGING_EMAIL_DOMAIN = "thezeromilesmeatcompany.co.uk";

export function allowedRecipients(to: string | string[], appEnv: string): string[] {
  const list = [to].flat();
  if (appEnv !== "staging") return list;
  return list.filter((address) => {
    const bare = (/<([^>]+)>\s*$/.exec(address)?.[1] ?? address).trim().toLowerCase();
    return bare.split("@").length === 2 && bare.endsWith(`@${STAGING_EMAIL_DOMAIN}`);
  });
}
