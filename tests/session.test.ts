import { afterEach, describe, expect, it, vi } from "vitest";

import { applyNewPassword } from "@/lib/password-reset";
import { createToken, findActiveUser, verifyToken } from "@/lib/session";

import { makeUser, prisma } from "./helpers";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("session secret in production", () => {
  it("refuses the committed development placeholder", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv(
      "SESSION_SECRET",
      "development-only-session-secret-do-not-deploy-this-value",
    );

    expect(() => createToken("user-1")).toThrow(/real value/);
  });

  it("accepts a real 32+ character secret", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SESSION_SECRET", "x".repeat(64));

    expect(createToken("user-1")).toMatch(/\w+\.\w+/);
  });
});

describe("session invalidation after a password reset", () => {
  it("refuses a token signed before the reset and accepts the next one", async () => {
    const user = await makeUser("attendee");

    const before = verifyToken(createToken(user.id, 0));
    expect(before).not.toBeNull();
    await expect(findActiveUser(user.id, before!.v)).resolves.toMatchObject({
      id: user.id,
    });

    await applyNewPassword(user.id, "new-password-hash");

    // The old cookie is still signed and unexpired, but its version no longer
    // matches the account, so it resolves to nobody.
    await expect(findActiveUser(user.id, before!.v)).resolves.toBeNull();
    await expect(
      findActiveUser(user.id, verifyToken(createToken(user.id, 1))!.v),
    ).resolves.toMatchObject({ id: user.id });

    const account = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { passwordHash: true, sessionEpoch: true },
    });
    expect(account.passwordHash).toBe("new-password-hash");
    expect(account.sessionEpoch).toBe(1);
  });
});
