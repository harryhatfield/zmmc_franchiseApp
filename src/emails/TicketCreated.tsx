import { Heading, Section, Text } from "@react-email/components";
import { EmailLayout, PrimaryButton, bodyText, colours } from "./_layout";

export type TicketCreatedProps = {
  farmName: string;
  title: string;
  category: string;
  urgency: string;
  description: string;
  url: string;
};

export default function TicketCreated({ farmName, title, category, urgency, description, url }: TicketCreatedProps) {
  return (
    <EmailLayout preview={`New ticket from ${farmName}: ${title}`}>
      <Heading as="h1" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 24, color: colours.teal, margin: "0 0 16px" }}>
        New support ticket
      </Heading>
      <Text style={{ margin: "0 0 4px" }}>
        <strong>Farm:</strong> {farmName}
      </Text>
      <Text style={{ margin: "0 0 4px" }}>
        <strong>Category:</strong> {category}
      </Text>
      <Text style={{ margin: "0 0 16px" }}>
        <strong>Urgency:</strong> {urgency}
      </Text>
      <Text style={{ margin: "0 0 4px" }}>
        <strong>{title}</strong>
      </Text>
      <Text style={{ ...bodyText, whiteSpace: "pre-wrap" }}>{description}</Text>
      <Section style={{ margin: "24px 0 0" }}>
        <PrimaryButton href={url}>Open ticket</PrimaryButton>
      </Section>
    </EmailLayout>
  );
}

TicketCreated.PreviewProps = {
  farmName: "Berkshire Broilers",
  title: "Plucker not starting",
  category: "Equipment",
  urgency: "Urgent",
  description: "The plucker trips the breaker as soon as it starts.",
  url: "http://localhost:3000/admin",
} satisfies TicketCreatedProps;
