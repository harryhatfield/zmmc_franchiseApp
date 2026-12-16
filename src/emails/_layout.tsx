import { Body, Container, Head, Hr, Html, Img, Preview, Section, Text } from "@react-email/components";
import type { ReactNode } from "react";

export const colours = { teal: "#0F1818", gold: "#C9A961", cream: "#F5ECD5", text: "#1F2A2A", muted: "#5B6666" };

/** Absolute address of the email logo; emails cannot use relative links. */
function logoUrl(): string | null {
  const base = process.env.NEXT_PUBLIC_APP_URL;
  return base ? `${base.replace(/\/$/, "")}/brand/roundel-gold-email.png` : null;
}

export function EmailLayout({ preview, children }: { preview: string; children: ReactNode }) {
  return (
    <Html lang="en-GB">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: colours.cream, margin: 0, padding: "24px 0", fontFamily: "Inter, Arial, Helvetica, sans-serif" }}>
        <Container style={{ maxWidth: 520, margin: "0 auto", backgroundColor: "#ffffff", borderRadius: 8, overflow: "hidden" }}>
          <Section style={{ backgroundColor: colours.teal, padding: "20px 28px" }}>
            {logoUrl() ? (
              <Img src={logoUrl()!} width="49" height="56" alt="" style={{ display: "block", marginBottom: 10 }} />
            ) : null}
            <Text style={{ margin: 0, color: colours.gold, fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 22, letterSpacing: 1 }}>
              The Zero Miles Meat Company®
            </Text>
          </Section>
          <Section style={{ padding: "28px", color: colours.text, fontSize: 16, lineHeight: "24px" }}>{children}</Section>
          <Hr style={{ borderColor: "#E4DCC6", margin: 0 }} />
          <Section style={{ padding: "16px 28px" }}>
            <Text style={{ margin: 0, color: colours.muted, fontSize: 12, lineHeight: "18px" }}>
              Sent by the ZMMC franchisee platform. Reply to this email to contact the ZMMC team.
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

/** Body text at 16px. React Email's <Text> defaults to 14px, which is small on a phone. */
export const bodyText = { fontSize: 16, lineHeight: "24px" } as const;

export function PrimaryButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      style={{
        display: "inline-block",
        backgroundColor: colours.teal,
        color: colours.cream,
        padding: "14px 24px",
        borderRadius: 6,
        fontWeight: 600,
        textDecoration: "none",
      }}
    >
      {children}
    </a>
  );
}
