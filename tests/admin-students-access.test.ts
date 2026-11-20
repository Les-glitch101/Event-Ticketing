import { beforeEach, describe, expect, it, vi } from "vitest";

import StudentApprovalsPage from "@/app/(app)/admin/students/page";
import { createToken } from "@/lib/session";

import { makeUser, resetDb } from "./helpers";

const { redirectMock, cookieState } = vi.hoisted(() => ({
  redirectMock: vi.fn((path: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${path};307;`,
    });
  }),
  cookieState: { token: null as string | null },
}));

vi.mock("next/navigation", () => ({ redirect: redirectMock }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      cookieState.token ? { name, value: cookieState.token } : undefined,
  }),
}));

beforeEach(async () => {
  await resetDb();
  cookieState.token = null;
  redirectMock.mockClear();
});

async function openPage() {
  return StudentApprovalsPage({ searchParams: Promise.resolve({}) });
}

describe("the student approval page is admin-only", () => {
  it("redirects an organiser home", async () => {
    const organiser = await makeUser("organiser");
    cookieState.token = createToken(organiser.id);

    await expect(openPage()).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(redirectMock).toHaveBeenCalledWith("/");
  });

  it("redirects an attendee home", async () => {
    const attendee = await makeUser("attendee");
    cookieState.token = createToken(attendee.id);

    await expect(openPage()).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(redirectMock).toHaveBeenCalledWith("/");
  });

  it("lets an admin open the queue", async () => {
    const admin = await makeUser("admin");
    cookieState.token = createToken(admin.id);

    await expect(openPage()).resolves.toBeTruthy();
    expect(redirectMock).not.toHaveBeenCalled();
  });
});
