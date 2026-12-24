import { Heading, Text } from "@react-email/components";
import { EmailLayout, bodyText, colours } from "./_layout";

export type DeliveryReceiptProps = { farmName: string; customer: string; deliveredAt: string; rows: { label: string; value: string }[] };

export default function DeliveryReceipt({ farmName, customer, deliveredAt, rows }: DeliveryReceiptProps) {
  return (
    <EmailLayout preview={`Delivered to ${customer}, ${deliveredAt}`}>
      <Heading as="h1" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 24, color: colours.teal, margin: "0 0 16px" }}>
        Delivery receipt
      </Heading>
      <Text style={bodyText}>
        <strong>{farmName}</strong> delivered your order to {customer} on {deliveredAt}.
      </Text>
      {rows.map((r) => (
        <Text key={r.label} style={{ margin: "0 0 4px", fontSize: 16 }}>
          {r.label}: <strong>{r.value}</strong>
        </Text>
      ))}
      <Text style={{ ...bodyText, margin: "16px 0 0" }}>Keep the birds at 4 °C or below.</Text>
    </EmailLayout>
  );
}

DeliveryReceipt.PreviewProps = {
  farmName: "Berkshire Broilers",
  customer: "Example Butcher",
  deliveredAt: "Wednesday 14 April 2027 at 12:05",
  rows: [
    { label: "Batch", value: "0327" },
    { label: "Birds", value: "80 birds, 164.0 kg" },
    { label: "Received by", value: "R. Example" },
  ],
} satisfies DeliveryReceiptProps;
