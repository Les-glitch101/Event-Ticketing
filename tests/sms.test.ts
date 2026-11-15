import { afterEach, describe, expect, it, vi } from "vitest";

import { smsPreviewMode } from "@/lib/sms";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("smsPreviewMode", () => {
  it("is on in development without provider credentials", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    vi.stubEnv("TWILIO_FROM_NUMBER", "");

    expect(smsPreviewMode()).toBe(true);
  });

  it("is off once all three credentials are set", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "token");
    vi.stubEnv("TWILIO_FROM_NUMBER", "+12025550123");

    expect(smsPreviewMode()).toBe(false);
  });

  it("stays off when only some credentials are set", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    vi.stubEnv("TWILIO_FROM_NUMBER", "+12025550123");

    expect(smsPreviewMode()).toBe(true);
  });

  it("is off in production even with no credentials", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    vi.stubEnv("TWILIO_FROM_NUMBER", "");

    expect(smsPreviewMode()).toBe(false);
  });
});
