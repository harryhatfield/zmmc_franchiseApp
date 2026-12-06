import { Heading, Section, Text } from "@react-email/components";
import { EmailLayout, PrimaryButton, bodyText, colours } from "./_layout";

export type TicketReplyProps = { title: string; authorName: string; body: string; url: string };

export default function TicketReply({ title, authorName, body, url }: TicketReplyProps) {
  return (
    <EmailLayout preview={`New reply on: ${title}`}>
      <Heading as="h1" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 24, color: colours.teal, margin: "0 0 16px" }}>
        New reply on your ticket
      </Heading>
      <Text style={{ margin: "0 0 4px" }}>
        <strong>{title}</strong>
      </Text>
      <Text style={{ margin: "0 0 16px", color: colours.muted }}>{authorName} wrote:</Text>
      <Text style={{ ...bodyText, whiteSpace: "pre-wrap", borderLeft: `3px solid ${colours.gold}`, paddingLeft: 12 }}>{body}</Text>
      <Section style={{ margin: "24px 0 0" }}>
        <PrimaryButton href={url}>View ticket</PrimaryButton>
      </Section>
    </EmailLayout>
  );
}

TicketReply.PreviewProps = {
  title: "Plucker not starting",
  authorName: "ZMMC Operations",
  body: "Thanks, we are sending a replacement motor today.",
  url: "http://localhost:3000/dashboard",
} satisfies TicketReplyProps;
