import { Body, Container, Head, Html, Img, Link, Preview, Section, Text } from "@react-email/components";
import { Fragment, type ReactNode } from "react";

/** Discovery Day emails (handoff/discovery-days/docs/EMAILS.md): gold lockup on teal, gold buttons. */

const c = { teal: "#0F1818", gold: "#C9A961", cream: "#F5ECD5", ink: "#1d1d1b", muted: "#666666", line: "#E4DCC6" };
const p = { fontSize: 16, lineHeight: "24px", margin: "0 0 14px", color: c.ink } as const;

export type DiscoveryButton = { label: string; href: string; alt?: boolean };

export type DiscoveryEmailProps = {
  preview: string;
  logoUrl: string;
  first: string;
  /** Paragraphs before the details box. A paragraph may be bold (`strong`). */
  intro: (string | { strong: string })[];
  /** Lines of the details box. The first is shown in bold. */
  details?: string[];
  /** Paragraphs after the details box. */
  body?: (string | { strong: string })[];
  /** The biosecurity and working farm lines. */
  farmNotes?: { biosecurity: string; workingFarm: string };
  /** Paragraphs just before the buttons. */
  beforeButtons?: string[];
  buttons?: DiscoveryButton[];
  /** Paragraphs after the buttons. */
  after?: string[];
  contact: string;
  /** The privacy notice on the main website, linked in the footer. */
  privacyUrl?: string;
};

function Para({ value }: { value: string | { strong: string } }) {
  if (typeof value !== "string") return <Text style={p}><strong>{value.strong}</strong></Text>;
  // Line breaks inside a paragraph, such as the list of open dates in a waiting list email.
  const lines = value.split("\n");
  return (
    <Text style={p}>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 ? <br /> : null}
          {line}
        </Fragment>
      ))}
    </Text>
  );
}

function Button({ b }: { b: DiscoveryButton }) {
  return (
    <a
      href={b.href}
      style={{
        display: "inline-block",
        margin: "0 10px 10px 0",
        padding: "13px 22px",
        borderRadius: 3,
        textDecoration: "none",
        fontFamily: "Anton, Impact, 'Arial Narrow', sans-serif",
        fontSize: 15,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        backgroundColor: b.alt ? "#ffffff" : c.gold,
        color: c.teal,
        border: b.alt ? `1px solid ${c.teal}` : `1px solid ${c.gold}`,
      }}
    >
      {b.label}
    </a>
  );
}

export default function DiscoveryDayEmail(props: DiscoveryEmailProps) {
  const { preview, logoUrl, first, intro, details, body, farmNotes, beforeButtons, buttons, after, contact, privacyUrl } = props;
  return (
    <Html lang="en-GB">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: c.cream, margin: 0, padding: "24px 0", fontFamily: "Inter, Arial, Helvetica, sans-serif" }}>
        <Container style={{ maxWidth: 560, margin: "0 auto", backgroundColor: "#ffffff", borderRadius: 8, overflow: "hidden" }}>
          <Section style={{ backgroundColor: c.teal, padding: "18px 24px" }}>
            <Img src={logoUrl} height="46" alt="The Zero Miles Meat Company" style={{ display: "block", height: 46, width: "auto" }} />
          </Section>
          <Section style={{ padding: "24px" }}>
            <Text style={p}>Hi {first},</Text>
            {intro.map((x, i) => (
              <Para key={`i${i}`} value={x} />
            ))}
            {details?.length ? (
              <Section style={{ backgroundColor: c.cream, borderRadius: 8, padding: "12px 16px", margin: "4px 0 16px" }}>
                {details.map((line, i) => (
                  <Text key={line} style={{ margin: 0, fontSize: 16, lineHeight: "26px", color: c.ink }}>
                    {i === 0 ? <strong>{line}</strong> : line}
                  </Text>
                ))}
              </Section>
            ) : null}
            {body?.map((x, i) => (
              <Para key={`b${i}`} value={x} />
            ))}
            {farmNotes ? (
              <>
                <Note label="Biosecurity" text={farmNotes.biosecurity} />
                <Note label="Working farm" text={farmNotes.workingFarm} />
              </>
            ) : null}
            {beforeButtons?.map((x) => (
              <Text key={x} style={p}>
                {x}
              </Text>
            ))}
            {buttons?.length ? <Section style={{ margin: "8px 0 8px" }}>{buttons.map((b) => <Button key={b.label} b={b} />)}</Section> : null}
            {after?.map((x) => (
              <Text key={x} style={p}>
                {x}
              </Text>
            ))}
            <Text style={{ ...p, margin: "20px 0 0" }}>
              Best wishes,
              <br />
              Harry and Maciej
              <br />
              The Zero Miles Meat Company
            </Text>
          </Section>
          <Section style={{ borderTop: `1px solid ${c.line}`, padding: "14px 24px" }}>
            <Text style={{ margin: 0, fontSize: 12, lineHeight: "18px", color: c.muted }}>
              Questions? Reply to this email or contact {contact}.
              {privacyUrl ? (
                <>
                  {" "}
                  Read our{" "}
                  <Link href={privacyUrl} style={{ color: c.muted, textDecoration: "underline" }}>
                    privacy notice
                  </Link>
                  .
                </>
              ) : null}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

function Note({ label, text }: { label: string; text: string }): ReactNode {
  return (
    <Text style={{ ...p, fontSize: 14, lineHeight: "21px", borderLeft: `4px solid ${c.gold}`, backgroundColor: "#faf6ea", padding: "8px 12px" }}>
      <strong>{label}:</strong> {text}
    </Text>
  );
}
