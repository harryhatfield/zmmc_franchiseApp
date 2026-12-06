/**
 * Sends a test email through the app's own wrapper (src/lib/email/send.ts).
 *
 *   npm run email:test -- someone@example.com
 *
 * Reads .env.local / .env. Without RESEND_API_KEY it only prints the email.
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

async function main() {
  const to = process.argv[2];
  if (!to) throw new Error("Usage: npm run email:test -- someone@example.com");

  const [{ sendEmail }, { env }, { default: TestEmail }] = await Promise.all([
    import("../src/lib/email/send"),
    import("../src/lib/env"),
    import("../src/emails/TestEmail"),
  ]);
  const sentAt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date());

  const result = await sendEmail({
    to,
    subject: "ZMMC platform email check",
    react: <TestEmail environment={env().APP_ENV} sentAt={sentAt} />,
  });
  console.log(result.logged ? "Printed only (no RESEND_API_KEY)." : `Sent. Resend id: ${result.id}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
