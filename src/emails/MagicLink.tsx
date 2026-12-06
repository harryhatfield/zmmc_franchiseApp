import { Heading, Link, Section, Text } from "@react-email/components";
import { EmailLayout, PrimaryButton, bodyText, colours } from "./_layout";

export type MagicLinkProps = { url: string; host: string };

export default function MagicLink({ url, host }: MagicLinkProps) {
  return (
    <EmailLayout preview="Your sign in link for the ZMMC platform">
      <Heading as="h1" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 26, color: colours.teal, margin: "0 0 16px" }}>
        Sign in to ZMMC
      </Heading>
      <Text style={bodyText}>Use the button below to sign in to {host}. The link works once and expires in 24 hours.</Text>
      <Section style={{ margin: "24px 0" }}>
        <PrimaryButton href={url}>Sign in</PrimaryButton>
      </Section>
      <Text style={{ fontSize: 14, color: colours.muted }}>
        If the button does not work, copy this link into your browser:
        <br />
        <Link href={url} style={{ color: colours.teal, wordBreak: "break-all" }}>
          {url}
        </Link>
      </Text>
      <Text style={{ fontSize: 14, color: colours.muted }}>If you did not ask to sign in, you can ignore this email.</Text>
    </EmailLayout>
  );
}

MagicLink.PreviewProps = { url: "http://localhost:3000/api/auth/callback/resend?token=example", host: "app.zmmc.co.uk" } satisfies MagicLinkProps;
