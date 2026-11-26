import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resendTicketEmailAction } from "@/lib/actions/tickets";
import { formatMinutesLeft } from "@/lib/countdown";
import { resetRateLimits } from "@/lib/rate-limit";
import { createToken } from "@/lib/session";
import { emailTicketsByIds } from "@/lib/ticket-email";
import {
  noteTicketEmailSent,
  ticketEmailWaitSeconds,
} from "@/lib/ticket-email-rules";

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
  resetRateLimits();
  cookieState.token = null;
  redirectMock.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function paidTickets(quantity = 1) {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const event = await makeEvent(organiser, { status: "published" });
  const type = await makeType(event.id, { quantity });
  const tickets = await bookAndPay(attendee, event.id, type.id, quantity);
  return { attendee, tickets };
}

function resendForm(ticketId: string) {
  const data = new FormData();
  data.set("ticketId", ticketId);
  return data;
}

// The action always ends in a redirect, so a successful send is the redirect
// that carries resent= and a refusal is the one carrying problem=.
function resend(ticketId: string) {
  return resendTicketEmailAction(resendForm(ticketId));
}

describe("ticket resend", () => {
  it("emails a valid ticket", async () => {
    const { attendee, tickets } = await paidTickets();

    await expect(
      emailTicketsByIds(attendee.id, [tickets[0].id]),
    ).resolves.toMatchObject({ delivered: false, preview: true });
  });

  it("refuses a cancelled or used ticket instead of sending its code", async () => {
    const { attendee, tickets } = await paidTickets();
    const original = tickets[0].code;

    for (const status of ["cancelled", "used"]) {
      await prisma.ticket.update({
        where: { id: tickets[0].id },
        data: { status },
      });

      // The message names the rule; before the status filter this sent a
      // working-looking PDF with a code the door would refuse.
      await expect(
        emailTicketsByIds(attendee.id, [tickets[0].id]),
      ).rejects.toThrow(/Only a valid ticket can be emailed/);
    }

    const unchanged = await prisma.ticket.findUniqueOrThrow({
      where: { id: tickets[0].id },
      select: { code: true },
    });
    expect(unchanged.code).toBe(original);
  });

  it("sends once, then holds the next send for fifteen minutes", async () => {
    const { attendee, tickets } = await paidTickets();
    cookieState.token = createToken(attendee.id);

    await expect(resend(tickets[0].id)).rejects.toMatchObject({
      digest: expect.stringContaining("resent="),
    });

    await expect(resend(tickets[0].id)).rejects.toMatchObject({
      digest: expect.stringContaining("problem="),
    });
    expect(redirectMock.mock.calls.at(-1)?.[0]).toMatch(/Wait%2015%20minutes/);
  });

  it("allows the ticket to be emailed again once the fifteen minutes pass", async () => {
    const { attendee, tickets } = await paidTickets();
    cookieState.token = createToken(attendee.id);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-25T10:00:00Z"));

    await expect(resend(tickets[0].id)).rejects.toMatchObject({
      digest: expect.stringContaining("resent="),
    });

    vi.setSystemTime(new Date("2026-11-25T10:15:05Z"));

    await expect(resend(tickets[0].id)).rejects.toMatchObject({
      digest: expect.stringContaining("resent="),
    });
  });

  it("does not let one ticket's cooldown hold up another ticket", async () => {
    const { attendee, tickets } = await paidTickets(2);
    cookieState.token = createToken(attendee.id);

    await expect(resend(tickets[0].id)).rejects.toMatchObject({
      digest: expect.stringContaining("resent="),
    });
    await expect(resend(tickets[1].id)).rejects.toMatchObject({
      digest: expect.stringContaining("resent="),
    });
  });

  it("still caps six ticket emails inside ten minutes", async () => {
    const { attendee, tickets } = await paidTickets(6);
    cookieState.token = createToken(attendee.id);

    for (const ticket of tickets.slice(0, 5)) {
      await expect(resend(ticket.id)).rejects.toMatchObject({
        digest: expect.stringContaining("resent="),
      });
    }

    await expect(resend(tickets[5].id)).rejects.toMatchObject({
      digest: expect.stringContaining("problem="),
    });
    expect(redirectMock.mock.calls.at(-1)?.[0]).toMatch(/Too%20many%20ticket%20emails/);
  });
});

describe("ticket email cooldown", () => {
  it("starts when the purchase email goes out", () => {
    noteTicketEmailSent("ticket-a");

    expect(ticketEmailWaitSeconds("ticket-a")).toBe(900);
    expect(ticketEmailWaitSeconds("ticket-b")).toBe(0);
  });

  it("counts down in minutes, rounding up", () => {
    expect(formatMinutesLeft(900)).toBe("15 minutes");
    expect(formatMinutesLeft(61)).toBe("2 minutes");
    expect(formatMinutesLeft(60)).toBe("1 minute");
    expect(formatMinutesLeft(0)).toBe("less than a minute");
  });
});
