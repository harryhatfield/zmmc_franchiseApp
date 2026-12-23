import "server-only";
import { render } from "@react-email/render";
import type { ReactElement } from "react";
import { Resend } from "resend";
import { env } from "@/lib/env";
import { allowedRecipients } from "./recipients";

export type SendEmailInput = {
  to: string | string[];
  subject: string;
  react: ReactElement;
  replyTo?: string;
  /** Defaults to EMAIL_FROM. Discovery Days send from their own address. */
  from?: string;
  attachments?: { filename: string; content: Buffer; contentType?: string }[];
};

export type SendEmailResult = { id: string | null; logged: boolean };

let client: Resend | undefined;

/** The only way the app sends email. */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const config = env();
  const to = allowedRecipients(input.to, config.APP_ENV);
  if (to.length === 0) {
    console.info(`[email] Not sent: staging only emails ZMMC. Subject: ${input.subject}`);
    return { id: null, logged: true };
  }
  const [html, text] = await Promise.all([
    render(input.react),
    render(input.react, { plainText: true }),
  ]);

  if (!config.RESEND_API_KEY) {
    // Development without a key: log instead of sending. env.ts requires a key elsewhere.
    console.info(
      `\n[email] (not sent, RESEND_API_KEY unset)\nTo: ${[input.to].flat().join(", ")}\nSubject: ${input.subject}\n${(input.attachments ?? []).map((a) => `Attachment: ${a.filename}\n`).join("")}\n${text}\n`,
    );
    return { id: null, logged: true };
  }

  client ??= new Resend(config.RESEND_API_KEY);
  const payload = {
    from: input.from ?? config.EMAIL_FROM,
    to,
    replyTo: input.replyTo ?? config.EMAIL_REPLY_TO,
    subject: input.subject,
    html,
    text,
    attachments: input.attachments,
  };
  let { data, error } = await client.emails.send(payload);
  // Resend allows a few sends a second. A booking can send three emails at once, so wait and retry.
  for (let attempt = 1; error?.name === "rate_limit_exceeded" && attempt <= 3; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    ({ data, error } = await client.emails.send(payload));
  }
  if (error) throw new Error(`Resend failed to send "${input.subject}": ${error.name}: ${error.message}`);
  return { id: data?.id ?? null, logged: false };
}
