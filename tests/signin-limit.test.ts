import { beforeEach, describe, expect, it, vi } from "vitest";

import { signInAction } from "@/lib/actions/auth";

import { makeUser, resetDb } from "./helpers";

const { compareMock, cookieSet, redirectMock } = vi.hoisted(() => ({
  compareMock: vi.fn(),
  cookieSet: vi.fn(),
  redirectMock: vi.fn((path: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${path};307;`,
    });
  }),
}));

vi.mock("bcryptjs", () => ({
  default: { compare: compareMock, hash: vi.fn() },
}));

vi.mock("next/navigation", () => ({ redirect: redirectMock }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    set: cookieSet,
    get: () => undefined,
    delete: vi.fn(),
  }),
}));

function form(email: string, password: string) {
  const data = new FormData();
  data.set("email", email);
  data.set("password", password);
  return data;
}

beforeEach(async () => {
  await resetDb();
  compareMock.mockReset();
  cookieSet.mockClear();
  redirectMock.mockClear();
});

describe("sign-in fail-only limit", () => {
  it("does not count successful sign-ins toward a lockout", async () => {
    const user = await makeUser("attendee");
    compareMock.mockResolvedValue(true);

    for (let attempt = 0; attempt < 12; attempt += 1) {
      await expect(
        signInAction({}, form(user.email, "Password123!")),
      ).rejects.toMatchObject({
        digest: expect.stringContaining("NEXT_REDIRECT"),
      });
    }

    expect(redirectMock).toHaveBeenCalledTimes(12);
    expect(cookieSet).toHaveBeenCalledTimes(12);
  });

  it("still locks after repeated wrong credentials", async () => {
    const user = await makeUser("attendee");
    compareMock.mockResolvedValue(false);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      await expect(
        signInAction({}, form(user.email, "wrong-password")),
      ).resolves.toMatchObject({
        error: "Email or password is incorrect.",
      });
    }

    compareMock.mockResolvedValue(true);
    await expect(
      signInAction({}, form(user.email, "Password123!")),
    ).resolves.toMatchObject({
      error: expect.stringMatching(/Too many sign-in attempts/),
    });
    expect(redirectMock).not.toHaveBeenCalled();
  });
});
