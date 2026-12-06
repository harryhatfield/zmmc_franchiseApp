import { Heading, Text } from "@react-email/components";
import { EmailLayout, bodyText, colours } from "./_layout";

export type TestEmailProps = { environment: string; sentAt: string };

/** Sent by `npm run email:test` to prove the Resend setup for an environment. */
export default function TestEmail({ environment, sentAt }: TestEmailProps) {
  return (
    <EmailLayout preview="ZMMC platform email check">
      <Heading as="h1" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 26, color: colours.teal, margin: "0 0 16px" }}>
        Email is working
      </Heading>
      <Text style={bodyText}>This is a test message from the ZMMC franchisee platform. Sign in links and ticket notifications will arrive like this.</Text>
      <Text style={{ fontSize: 14, color: colours.muted }}>
        Environment: {environment}
        <br />
        Sent: {sentAt}
      </Text>
      <Text style={{ fontSize: 14, color: colours.muted }}>No action is needed.</Text>
    </EmailLayout>
  );
}

TestEmail.PreviewProps = { environment: "development", sentAt: "06/12/2026 11:30" } satisfies TestEmailProps;
