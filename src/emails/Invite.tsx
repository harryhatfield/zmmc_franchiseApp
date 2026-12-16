import { Heading, Text } from "@react-email/components";
import { EmailLayout, PrimaryButton, bodyText, colours } from "./_layout";

export type InviteProps = { farmName: string; signInUrl: string; email: string; invitedBy: string | null };

/** Sent when ZMMC adds a farm (or a user to a farm). Sign in is by magic link to this address. */
export default function Invite({ farmName, signInUrl, email, invitedBy }: InviteProps) {
  return (
    <EmailLayout preview={`Your ZMMC farm portal account for ${farmName}`}>
      <Heading as="h1" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 26, color: colours.teal, margin: "0 0 16px" }}>
        Welcome to the ZMMC farm portal
      </Heading>
      <Text style={bodyText}>
        {invitedBy ? `${invitedBy} has` : "ZMMC has"} set up an account for you on the farm portal for {farmName}.
      </Text>
      <Text style={bodyText}>
        Sign in with this email address ({email}). We will email you a sign in link: there is no password.
      </Text>
      <PrimaryButton href={signInUrl}>Sign in</PrimaryButton>
      <Text style={{ ...bodyText, marginTop: 20 }}>
        The first time you sign in, you will be asked for your name and your farm&apos;s contact details.
      </Text>
      <Text style={{ fontSize: 14, color: colours.muted }}>If you were not expecting this, you can ignore this email.</Text>
    </EmailLayout>
  );
}

Invite.PreviewProps = {
  farmName: "Hampton Estate",
  signInUrl: "https://app.zmmc.co.uk/login",
  email: "owner@example.com",
  invitedBy: "Harry",
} satisfies InviteProps;
