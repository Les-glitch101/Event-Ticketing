// Sends one email through SendGrid's v3 Mail Send API. Twilio owns SendGrid,
// but it is a separate product with its own API key, so it gets its own
// configuration rather than riding on the Twilio SMS credentials.
//
// With no credentials and NODE_ENV not production, the message is printed to
// the server terminal and flagged as a preview. In production a missing
// configuration is an error, never a silent success.

export type EmailAttachment = {
  filename: string;
  content: Uint8Array;
  type: string;
};

type EmailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
};

type SendResult = {
  delivered: boolean;
  preview: boolean;
};

function sendGridConfig() {
  const key = process.env.SENDGRID_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    return null;
  }
  return { key, from, fromName: process.env.EMAIL_FROM_NAME };
}

// A testing shortcut for the demo accounts: one inbox instead of five. The real
// recipient stays in the subject line, so the tester can still tell whose code
// or ticket a message carries. Ignored in production, where it would deliver
// somebody else's mail to the wrong person.
function redirectAddress() {
  const address = process.env.EMAIL_REDIRECT_TO?.trim();
  if (!address || process.env.NODE_ENV === "production") {
    return null;
  }
  return address;
}

export function emailPreviewMode() {
  return process.env.NODE_ENV !== "production" && sendGridConfig() === null;
}

export async function sendEmail(input: EmailInput): Promise<SendResult> {
  const config = sendGridConfig();
  const redirect = redirectAddress();
  const to = redirect ?? input.to;
  const subject =
    redirect && redirect.toLowerCase() !== input.to.toLowerCase()
      ? `[was ${input.to}] ${input.subject}`
      : input.subject;

  if (!config) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "Email is not configured: set SENDGRID_API_KEY and EMAIL_FROM.",
      );
    }
    const attached = input.attachments?.length
      ? `\n[attachments: ${input.attachments.map((file) => file.filename).join(", ")}]`
      : "";
    const forwarded = redirect ? ` (redirected from ${input.to})` : "";
    console.log(
      `[email preview] to ${to}${forwarded}: ${subject}\n${input.text}${attached}`,
    );
    return { delivered: false, preview: true };
  }

  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    // A stalled provider must not hold a registration or payment request open
    // indefinitely. The caller already turns a throw into a friendly failure.
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: {
        email: config.from,
        ...(config.fromName ? { name: config.fromName } : {}),
      },
      subject,
      content: [
        { type: "text/plain", value: input.text },
        ...(input.html ? [{ type: "text/html", value: input.html }] : []),
      ],
      ...(input.attachments?.length
        ? {
            attachments: input.attachments.map((file) => ({
              content: Buffer.from(file.content).toString("base64"),
              filename: file.filename,
              type: file.type,
              disposition: "attachment",
            })),
          }
        : {}),
    }),
  });

  if (!response.ok) {
    // SendGrid puts the reason in the body; the API key is never echoed.
    throw new Error(
      `Email provider refused the message (${response.status}).`,
    );
  }

  return { delivered: true, preview: false };
}
