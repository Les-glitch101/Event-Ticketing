import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resendTicketEmailAction } from "@/lib/actions/tickets";
import { createToken } from "@/lib/session";
import { emailTicketsByIds } from "@/lib/ticket-email";

import {
  bookAndPay,
  makeEvent,
  makeType,
  makeUser,
  prisma,
  resetDb,
} from "./helpers";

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
  // Keep the suite offline; every send goes through the preview path.
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("SENDGRID_API_KEY", "");
  vi.stubEnv("EMAIL_FROM", "");
  await resetDb();
  cookieState.token = null;
  redirectMock.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function paidTicket() {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const event = await makeEvent(organiser, { status: "published" });
  const type = await makeType(event.id, { quantity: 5 });
  const [ticket] = await bookAndPay(attendee, event.id, type.id, 1);
  return { attendee, ticket };
}

function resendForm(ticketId: string) {
  const data = new FormData();
  data.set("ticketId", ticketId);
  return data;
}

describe("ticket resend", () => {
  it("emails a valid ticket", async () => {
    const { attendee, ticket } = await paidTicket();

    await expect(
      emailTicketsByIds(attendee.id, [ticket.id]),
    ).resolves.toMatchObject({ delivered: false, preview: true });
  });

  it("refuses a cancelled or used ticket instead of sending its code", async () => {
    const { attendee, ticket } = await paidTicket();
    const original = ticket.code;

    for (const status of ["cancelled", "used"]) {
      await prisma.ticket.update({
        where: { id: ticket.id },
        data: { status },
      });

      // The message names the rule; before the status filter this sent a
      // working-looking PDF with a code the door would refuse.
      await expect(
        emailTicketsByIds(attendee.id, [ticket.id]),
      ).rejects.toThrow(/Only a valid ticket can be emailed/);
    }

    const unchanged = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
      select: { code: true },
    });
    expect(unchanged.code).toBe(original);
  });

  it("throttles a resend loop without blocking a genuine retry", async () => {
    const { attendee, ticket } = await paidTicket();
    cookieState.token = createToken(attendee.id);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        resendTicketEmailAction(resendForm(ticket.id)),
      ).rejects.toMatchObject({
        digest: expect.stringContaining("resent="),
      });
    }

    await expect(
      resendTicketEmailAction(resendForm(ticket.id)),
    ).rejects.toMatchObject({
      digest: expect.stringContaining("problem="),
    });
    expect(redirectMock.mock.calls.at(-1)?.[0]).toMatch(
      /Too%20many%20ticket%20emails/,
    );
  });
});
