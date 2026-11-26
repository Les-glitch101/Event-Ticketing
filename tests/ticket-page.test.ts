import { beforeEach, describe, expect, it } from "vitest";

import { ticketFileName, ticketPdfFileName } from "@/lib/ticket-image";
import { findMyTicket } from "@/lib/tickets";

import { makeEvent, makeTicket, makeType, makeUser, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
});

describe("ticket page lookup (US-12)", () => {
  it("finds the ticket for the person holding it", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });
    const type = await makeType(event.id, { quantity: 5 });
    const ticket = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
    });

    const found = await findMyTicket(attendee, ticket.code);
    expect(found?.id).toBe(ticket.id);
    expect(found?.event.id).toBe(event.id);
    expect(found?.ticketType.name).toBe(type.name);
  });

  it("carries the event location, so the page can show the address", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, {
      status: "published",
      location: "1 Juta Street, Braamfontein",
    });
    const type = await makeType(event.id, { quantity: 5 });
    const ticket = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
    });

    const found = await findMyTicket(attendee, ticket.code);
    expect(found?.event.venue).toBe("Test venue");
    expect(found?.event.location).toBe("1 Juta Street, Braamfontein");
  });

  it("does not find someone else's ticket, even with the right code", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const other = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });
    const type = await makeType(event.id, { quantity: 5 });
    const ticket = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
    });

    expect(await findMyTicket(other, ticket.code)).toBeNull();
    // The organiser owns the event and still cannot open the ticket page.
    expect(await findMyTicket(organiser, ticket.code)).toBeNull();
  });

  it("does not find a code that was never issued", async () => {
    const attendee = await makeUser("attendee");
    expect(await findMyTicket(attendee, "AAAA-BBBB-CCCC-DDDD")).toBeNull();
  });

  it("keeps a cancelled ticket openable so its owner can see the state", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });
    const type = await makeType(event.id, { quantity: 5 });
    const ticket = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });

    const found = await findMyTicket(attendee, ticket.code);
    expect(found?.status).toBe("cancelled");
  });
});

describe("saved ticket file name (US-13)", () => {
  it("names the file after the code, without the dashes", () => {
    expect(ticketFileName("TIX7K4M9Q2XR")).toBe("ticket-TIX7K4M9Q2XR.png");
    expect(ticketFileName("8W2E-9ZMY-T7H4-X5VF-QXGF-BC0H-GC")).toBe(
      "ticket-8W2E9ZMYT7H4X5VFQXGFBC0HGC.png",
    );
  });

  it("falls back to a usable name when the code has no letters or digits", () => {
    expect(ticketFileName("----")).toBe("ticket-code.png");
  });

  it("gives the PDF its own extension from the same code", () => {
    expect(ticketPdfFileName("TIX7K4M9Q2XR")).toBe("ticket-TIX7K4M9Q2XR.pdf");
    expect(ticketPdfFileName("----")).toBe("ticket-code.pdf");
  });
});
