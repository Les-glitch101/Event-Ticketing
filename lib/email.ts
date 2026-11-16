// Sends one email through SendGrid's v3 Mail Send API. Twilio owns SendGrid,
// but it is a separate product with its own API key, so it gets its own
// configuration rather than riding on the Twilio SMS credentials.
//
// With no credentials and NODE_ENV not production, the message is printed to
// the server terminal and flagged as a preview. In production a missing
// configuration is an error, never a silent success.

type EmailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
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

export function emailPreviewMode() {
  return process.env.NODE_ENV !== "production" && sendGridConfig() === null;
}

export async function sendEmail(input: EmailInput): Promise<SendResult> {
  const config = sendGridConfig();

  if (!config) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "Email is not configured: set SENDGRID_API_KEY and EMAIL_FROM.",
      );
    }
    console.log(
      `[email preview] to ${input.to}: ${input.subject}\n${input.text}`,
    );
    return { delivered: false, preview: true };
  }

  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: input.to }] }],
      from: {
        email: config.from,
        ...(config.fromName ? { name: config.fromName } : {}),
      },
      subject: input.subject,
      content: [
        { type: "text/plain", value: input.text },
        ...(input.html ? [{ type: "text/html", value: input.html }] : []),
      ],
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
