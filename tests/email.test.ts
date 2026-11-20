import { afterEach, describe, expect, it, vi } from "vitest";

import { emailPreviewMode, sendEmail } from "@/lib/email";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("sendEmail attachments", () => {
  it("posts each attachment as base64 with its filename and type", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SENDGRID_API_KEY", "SG.test");
    vi.stubEnv("EMAIL_FROM", "tickets@example.com");

    let body: {
      attachments?: { content: string; filename: string; type: string; disposition: string }[];
    } = {};
    let signal: AbortSignal | null | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        body = JSON.parse(String(init?.body));
        signal = init?.signal as AbortSignal | null | undefined;
        return new Response(null, { status: 202 });
      }),
    );

    const content = new TextEncoder().encode("BEGIN:VCALENDAR");
    const result = await sendEmail({
      to: "thandi@example.com",
      subject: "Your ticket",
      text: "Attached.",
      attachments: [
        { filename: "event.ics", content, type: "text/calendar" },
      ],
    });

    expect(result).toEqual({ delivered: true, preview: false });
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(body.attachments).toHaveLength(1);
    expect(body.attachments?.[0]).toMatchObject({
      filename: "event.ics",
      type: "text/calendar",
      disposition: "attachment",
    });
    expect(
      Buffer.from(body.attachments?.[0].content ?? "", "base64").toString(),
    ).toBe("BEGIN:VCALENDAR");
  });
});

describe("emailPreviewMode", () => {
  it("is on in development without credentials", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SENDGRID_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "");

    expect(emailPreviewMode()).toBe(true);
  });

  it("is off once the key and sender are set", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SENDGRID_API_KEY", "SG.test");
    vi.stubEnv("EMAIL_FROM", "tickets@example.com");

    expect(emailPreviewMode()).toBe(false);
  });

  it("stays on when only the key is set", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SENDGRID_API_KEY", "SG.test");
    vi.stubEnv("EMAIL_FROM", "");

    expect(emailPreviewMode()).toBe(true);
  });

  it("is off in production even with no credentials", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SENDGRID_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "");

    expect(emailPreviewMode()).toBe(false);
  });
});
