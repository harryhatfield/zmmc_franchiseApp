import { Heading, Section, Text } from "@react-email/components";
import { FRIDGE_LIMIT_C } from "../lib/slaughter";
import { EmailLayout, PrimaryButton, bodyText, colours } from "./_layout";

export type FridgeAlertProps = {
  farmName: string;
  slaughterDate: string;
  readings: { temperature: string; time: string; note: string | null }[];
  url: string;
};

export default function FridgeAlert({ farmName, slaughterDate, readings, url }: FridgeAlertProps) {
  return (
    <EmailLayout preview={`Fridge alert at ${farmName}: ${readings.at(-1)?.temperature ?? ""}`}>
      <Heading as="h1" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 24, color: colours.teal, margin: "0 0 16px" }}>
        Fridge temperature alert
      </Heading>
      <Text style={bodyText}>
        The fridge at <strong>{farmName}</strong> has risen above {FRIDGE_LIMIT_C} °C after cooling, for the birds slaughtered on {slaughterDate}.
      </Text>
      {readings.map((r) => (
        <Text key={r.time} style={{ margin: "0 0 4px" }}>
          <strong>{r.temperature}</strong> at {r.time}
          {r.note ? ` (${r.note})` : ""}
        </Text>
      ))}
      <Text style={{ ...bodyText, margin: "16px 0 0" }}>Check the fridge, and note what was done with the next reading.</Text>
      <Section style={{ margin: "24px 0 0" }}>
        <PrimaryButton href={url}>Open the slaughter day</PrimaryButton>
      </Section>
    </EmailLayout>
  );
}

FridgeAlert.PreviewProps = {
  farmName: "Berkshire Broilers",
  slaughterDate: "Tuesday 13 April 2027",
  readings: [{ temperature: "6.2 °C", time: "14:05", note: "Door left open" }],
  url: "http://localhost:3000/slaughter",
} satisfies FridgeAlertProps;
