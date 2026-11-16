import { beforeEach, describe, expect, it } from "vitest";

import {
  createDiscountCode,
  discountStatus,
  listDiscountCodes,
  setDiscountActive,
} from "@/lib/discounts";
import { makeEvent, makeUser, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
});

const percentCode = {
  code: "STUDENT20",
  kind: "percent" as const,
  value: 20,
  maxUses: null,
  expiresAt: null,
};

describe("discount codes", () => {
  it("creates a code and lists it against the event", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser);

    await createDiscountCode(organiser, event.id, percentCode);

    const codes = await listDiscountCodes(event.id);
    expect(codes).toHaveLength(1);
    expect(codes[0]).toMatchObject({
      code: "STUDENT20",
      kind: "percent",
      value: 20,
      usedCount: 0,
      isActive: true,
    });
  });

  it("refuses the same code twice on one event", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser);

    await createDiscountCode(organiser, event.id, percentCode);

    await expect(
      createDiscountCode(organiser, event.id, percentCode),
    ).rejects.toThrow(/already a code on this event/);
  });

  it("allows the same code on a different event", async () => {
    const organiser = await makeUser("organiser");
    const first = await makeEvent(organiser);
    const second = await makeEvent(organiser);

    await createDiscountCode(organiser, first.id, percentCode);
    await createDiscountCode(organiser, second.id, percentCode);

    expect(await listDiscountCodes(first.id)).toHaveLength(1);
    expect(await listDiscountCodes(second.id)).toHaveLength(1);
  });

  it("refuses another organiser's event", async () => {
    const owner = await makeUser("organiser");
    const other = await makeUser("organiser");
    const event = await makeEvent(owner);

    await expect(
      createDiscountCode(other, event.id, percentCode),
    ).rejects.toThrow(/does not exist/);
  });

  it("switches a code off and on again", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser);
    const code = await createDiscountCode(organiser, event.id, percentCode);

    await setDiscountActive(organiser, event.id, code.id, false);
    expect((await listDiscountCodes(event.id))[0].isActive).toBe(false);

    await setDiscountActive(organiser, event.id, code.id, true);
    expect((await listDiscountCodes(event.id))[0].isActive).toBe(true);
  });
});

describe("discountStatus", () => {
  const now = new Date("2026-11-16T12:00:00Z");

  it("is active with no limits", () => {
    expect(
      discountStatus(
        { isActive: true, expiresAt: null, maxUses: null, usedCount: 0 },
        now,
      ),
    ).toBe("active");
  });

  it("expires once the date has passed", () => {
    expect(
      discountStatus(
        {
          isActive: true,
          expiresAt: new Date("2026-11-16T11:59:00Z"),
          maxUses: null,
          usedCount: 0,
        },
        now,
      ),
    ).toBe("expired");
  });

  it("runs out once the uses are spent", () => {
    expect(
      discountStatus(
        { isActive: true, expiresAt: null, maxUses: 5, usedCount: 5 },
        now,
      ),
    ).toBe("used_up");
  });

  it("reports off before any date or use rule", () => {
    expect(
      discountStatus(
        {
          isActive: false,
          expiresAt: new Date("2020-01-01T00:00:00Z"),
          maxUses: 1,
          usedCount: 1,
        },
        now,
      ),
    ).toBe("off");
  });
});
