import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cancelPhoneChange,
  pendingPhoneChange,
  requestPhoneChange,
  verifyPhoneChange,
} from "@/lib/phone-change";

import { makeUser, prisma, resetDb } from "./helpers";

const OLD_NUMBER = "+27821234567";
const NEW_NUMBER = "+27831234567";

beforeEach(async () => {
  // Keep the suite offline and make the development preview code available.
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("SENDGRID_API_KEY", "");
  vi.stubEnv("EMAIL_FROM", "");
  await resetDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function savedPhone(userId: string) {
  const account = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { phone: true },
  });
  return account.phone;
}

async function pendingCode(userId: string) {
  const record = await prisma.phoneChange.findUniqueOrThrow({
    where: { userId },
  });
  expect(record.previewCode).toMatch(/^\d{6}$/);
  return record.previewCode!;
}

function wrongCode(code: string) {
  return code === "000000" ? "000001" : "000000";
}

describe("contact number changes", () => {
  it("keeps the old number until the code sent to the account email is entered", async () => {
    const user = await makeUser("attendee");
    await prisma.user.update({
      where: { id: user.id },
      data: { phone: OLD_NUMBER },
    });

    const issued = await requestPhoneChange(user.id, NEW_NUMBER);
    expect(issued).toEqual({ preview: true });
    const code = await pendingCode(user.id);
    expect(await savedPhone(user.id)).toBe(OLD_NUMBER);

    await expect(
      verifyPhoneChange(user.id, wrongCode(code)),
    ).resolves.toMatchObject({ ok: false, error: /not right/ });
    expect(await savedPhone(user.id)).toBe(OLD_NUMBER);

    await expect(verifyPhoneChange(user.id, code)).resolves.toEqual({
      ok: true,
    });
    expect(await savedPhone(user.id)).toBe(NEW_NUMBER);
    expect(await prisma.phoneChange.count({ where: { userId: user.id } })).toBe(
      0,
    );
  });

  it("refuses an expired code and leaves the number alone", async () => {
    const user = await makeUser("attendee");
    await prisma.user.update({
      where: { id: user.id },
      data: { phone: OLD_NUMBER },
    });

    await requestPhoneChange(user.id, NEW_NUMBER);
    const code = await pendingCode(user.id);
    await prisma.phoneChange.update({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

    await expect(verifyPhoneChange(user.id, code)).resolves.toMatchObject({
      ok: false,
      error: /expired/,
    });
    expect(await savedPhone(user.id)).toBe(OLD_NUMBER);
  });

  it("drops an expired change instead of leaving the code form up", async () => {
    const user = await makeUser("attendee");
    await requestPhoneChange(user.id, NEW_NUMBER);
    await prisma.phoneChange.update({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

    await expect(pendingPhoneChange(user.id)).resolves.toEqual({
      pending: null,
      expiredDropped: true,
    });
    expect(await prisma.phoneChange.count({ where: { userId: user.id } })).toBe(
      0,
    );
    expect(await savedPhone(user.id)).toBeNull();
  });

  it("cancels a pending change so its code can no longer be entered", async () => {
    const user = await makeUser("attendee");
    await requestPhoneChange(user.id, NEW_NUMBER);
    const code = await pendingCode(user.id);

    await expect(cancelPhoneChange(user.id)).resolves.toBe(1);
    await expect(pendingPhoneChange(user.id)).resolves.toEqual({
      pending: null,
      expiredDropped: false,
    });

    await expect(verifyPhoneChange(user.id, code)).resolves.toMatchObject({
      ok: false,
    });
    expect(await savedPhone(user.id)).toBeNull();
  });

  it("replaces the pending number and stops the older code working", async () => {
    const user = await makeUser("attendee");

    await requestPhoneChange(user.id, NEW_NUMBER);
    const firstCode = await pendingCode(user.id);
    await requestPhoneChange(user.id, "+27841234567");

    const pending = await prisma.phoneChange.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(pending.phone).toBe("+27841234567");
    expect(pending.previewCode).not.toBe(firstCode);

    // The old code belonged to a number that is no longer waiting, so it must
    // not apply anything.
    await expect(verifyPhoneChange(user.id, firstCode)).resolves.toMatchObject(
      { ok: false },
    );
    expect(await savedPhone(user.id)).toBeNull();

    await expect(
      verifyPhoneChange(user.id, pending.previewCode!),
    ).resolves.toEqual({ ok: true });
    expect(await savedPhone(user.id)).toBe("+27841234567");
  });
});
