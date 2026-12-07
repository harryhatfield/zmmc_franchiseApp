import { Heading, Section, Text } from "@react-email/components";
import { EmailLayout, PrimaryButton, bodyText, colours } from "./_layout";

export type FeeStatementEmailProps = {
  farmName: string;
  number: string;
  month: string;
  lines: { label: string; amount: string }[];
  total: string;
  dueDate: string;
  termsDays: number;
  /** "Account name, sort code, account number"; omitted when ZMMC has not filled them in. */
  bank: { accountName: string; sortCode: string; accountNumber: string } | null;
  url: string;
};

/** A new monthly fee statement, sent to the farm's owners. */
export default function FeeStatementEmail({ farmName, number, month, lines, total, dueDate, termsDays, bank, url }: FeeStatementEmailProps) {
  return (
    <EmailLayout preview={`Fee statement ${number} for ${month}: ${total} due by ${dueDate}`}>
      <Heading as="h1" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 24, color: colours.teal, margin: "0 0 16px" }}>
        Fee statement {number}
      </Heading>
      <Text style={bodyText}>
        Your ZMMC franchise fee statement for {farmName}, {month}, is ready.
      </Text>
      {lines.map((l) => (
        <Text key={l.label} style={{ margin: "0 0 4px" }}>
          {l.label}: {l.amount}
        </Text>
      ))}
      <Text style={{ margin: "8px 0 16px" }}>
        <strong>Total owed: {total}</strong>
      </Text>
      <Text style={bodyText}>
        Payment is due within {termsDays} days, by {dueDate}.
        {bank ? ` Please pay ${bank.accountName}, sort code ${bank.sortCode}, account ${bank.accountNumber}, quoting ${number}.` : ""}
      </Text>
      <Section style={{ margin: "24px 0 0" }}>
        <PrimaryButton href={url}>View and print the statement</PrimaryButton>
      </Section>
    </EmailLayout>
  );
}

FeeStatementEmail.PreviewProps = {
  farmName: "Berkshire Broilers",
  number: "FS00001",
  month: "January 2027",
  lines: [
    { label: "Management Service Fee (6%)", amount: "£600.00" },
    { label: "Marketing Levy (1%)", amount: "£100.00" },
    { label: "VAT (20%)", amount: "£140.00" },
  ],
  total: "£840.00",
  dueDate: "03/03/2027",
  termsDays: 30,
  bank: { accountName: "The Zero Miles Meat Company Ltd", sortCode: "12-34-56", accountNumber: "12345678" },
  url: "http://localhost:3000/fee-statement/example",
} satisfies FeeStatementEmailProps;
