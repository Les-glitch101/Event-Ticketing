import { afterEach, describe, expect, it, vi } from "vitest";

import { emailPreviewMode } from "@/lib/email";

afterEach(() => {
  vi.unstubAllEnvs();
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
