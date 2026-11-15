// Sends one SMS through Twilio's Messages API. Deliberately a plain fetch: one
// request does not justify another dependency, and the error path stays visible.
//
// With no credentials and NODE_ENV not production, the message is printed to the
// server terminal instead. That keeps the whole flow testable locally without
// pretending an SMS was delivered; the UI says the code is in the terminal. In
// production a missing configuration is an error, never a silent success.

type SendResult = {
  delivered: boolean;
  preview: boolean;
};

function twilioConfig() {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) {
    return null;
  }
  return { sid, token, from };
}

// True only outside production with no provider configured. The verify and
// reset pages use this to decide whether showing the code in the page is
// allowed; production never takes this path.
export function smsPreviewMode() {
  return process.env.NODE_ENV !== "production" && twilioConfig() === null;
}

export async function sendSms(to: string, body: string): Promise<SendResult> {
  const config = twilioConfig();

  if (!config) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "SMS is not configured: set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER.",
      );
    }
    console.log(`[sms preview] to ${to}: ${body}`);
    return { delivered: false, preview: true };
  }

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${config.sid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.sid}:${config.token}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        To: to,
        From: config.from,
        Body: body,
      }),
    },
  );

  if (!response.ok) {
    // Twilio's JSON carries a code and message; the auth token is never echoed.
    const detail = (await response.json().catch(() => null)) as
      | { code?: number; message?: string }
      | null;
    throw new Error(
      `SMS provider refused the message (${response.status}${detail?.code ? `, code ${detail.code}` : ""}).`,
    );
  }

  return { delivered: true, preview: false };
}
