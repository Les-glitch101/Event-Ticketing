import { beforeEach, describe, expect, it } from "vitest";

import { applyQueuedScans } from "@/lib/door-queue";
import { scanTicket } from "@/lib/checkin";
import type { QueuedScanUpload } from "@/lib/door-types";

import { makeEvent, makeTicket, makeType, makeUser, prisma, resetDb } from "./helpers";

const HOUR = 60 * 60 * 1000;

beforeEach(async () => {
  await resetDb();
});

// An event that started an hour ago and ends in an hour, so the door is open and
// a scan from a few minutes ago sits inside the window.
async function openDoor() {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const event = await makeEvent(organiser, {
    status: "published",
    startsAt: new Date(Date.now() - 1 * HOUR),
    endsAt: new Date(Date.now() + 1 * HOUR),
  });
  const type = await makeType(event.id, { name: "Standard", quantity: 20 });
  const ticket = await makeTicket({
    eventId: event.id,
    ticketTypeId: type.id,
    attendeeId: attendee.id,
  });

  return { organiser, attendee, event, type, ticket };
}

let scanCounter = 0;

// A queue entry as the phone writes it: the device's own id, the code and the
// minute it was scanned.
function queued(
  code: string,
  scannedAt = new Date(Date.now() - 5 * 60 * 1000),
  clientScanId = `device-scan-${(scanCounter += 1)}`,
): QueuedScanUpload {
  return {
    clientScanId,
    code,
    scannedAt: scannedAt.toISOString(),
  };
}

describe("offline door sync", () => {
  it("admits a queued scan with the time it was actually taken", async () => {
    const { organiser, event, ticket } = await openDoor();
    const scannedAt = new Date(Date.now() - 12 * 60 * 1000);
    const entry = queued(ticket.code, scannedAt);

    const result = await applyQueuedScans(organiser, event, [entry]);

    expect(result.accepted).toBe(1);
    expect(result.refused).toBe(0);
    expect(result.outcomes[0]).toMatchObject({
      clientScanId: entry.clientScanId,
      result: "accepted",
    });

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.status).toBe("used");
    // The door's time, not the sync's.
    expect(after?.checkedInAt?.toISOString()).toBe(scannedAt.toISOString());
    expect(after?.checkedInById).toBe(organiser.id);

    const [row] = await prisma.checkIn.findMany({ where: { ticketId: ticket.id } });
    expect(row.result).toBe("accepted");
    expect(row.clientScanId).toBe(entry.clientScanId);
    expect(row.scannedAt.toISOString()).toBe(scannedAt.toISOString());
  });

  it("applies a scan taken during the event even though the sync arrives after it", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    // The door shut an hour ago; the scan was taken half an hour before the end.
    const endsAt = new Date(Date.now() - 4 * HOUR);
    const event = await makeEvent(organiser, {
      status: "published",
      startsAt: new Date(endsAt.getTime() - 2 * HOUR),
      endsAt,
    });
    const type = await makeType(event.id, { quantity: 5 });
    const ticket = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
    });

    const result = await applyQueuedScans(organiser, event, [
      queued(ticket.code, new Date(endsAt.getTime() - 30 * 60 * 1000)),
    ]);

    expect(result.accepted).toBe(1);
    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.status).toBe("used");
  });

  it("does nothing extra when the same batch is sent again", async () => {
    const { organiser, event, ticket } = await openDoor();
    const batch = [queued(ticket.code)];

    const first = await applyQueuedScans(organiser, event, batch);
    expect(first.accepted).toBe(1);
    const admitted = await prisma.ticket.findUnique({ where: { id: ticket.id } });

    const second = await applyQueuedScans(organiser, event, batch);
    expect(second.accepted).toBe(0);
    expect(second.refused).toBe(0);
    expect(second.outcomes[0]).toMatchObject({ result: "duplicate" });

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.checkedInAt?.getTime()).toBe(admitted?.checkedInAt?.getTime());
    expect(await prisma.checkIn.count({ where: { ticketId: ticket.id } })).toBe(1);
  });

  it("keeps an admission already made at another door and reports the clash", async () => {
    const { organiser, event, ticket } = await openDoor();
    // Somebody scanned the same ticket on a connected phone first.
    await scanTicket(organiser, event.id, ticket.code);
    const online = await prisma.ticket.findUnique({ where: { id: ticket.id } });

    const result = await applyQueuedScans(organiser, event, [
      queued(ticket.code, new Date(Date.now() - 20 * 60 * 1000)),
    ]);

    expect(result.refused).toBe(1);
    expect(result.outcomes[0].result).toBe("already_used");
    expect(result.outcomes[0].message).toContain("The ticket was not changed.");

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.checkedInAt?.getTime()).toBe(online?.checkedInAt?.getTime());

    // The attempt is still recorded, so the organiser can see it happened.
    const results = (
      await prisma.checkIn.findMany({
        where: { ticketId: ticket.id },
        orderBy: { scannedAt: "asc" },
      })
    ).map((row) => row.result);
    expect(results).toContain("already_used");
  });

  it("admits only the first of two queued scans for the same ticket", async () => {
    const { organiser, event, ticket } = await openDoor();
    const now = Date.now();

    const result = await applyQueuedScans(organiser, event, [
      queued(ticket.code, new Date(now - 10 * 60 * 1000)),
      queued(ticket.code, new Date(now - 4 * 60 * 1000)),
    ]);

    expect(result.accepted).toBe(1);
    expect(result.refused).toBe(1);
    expect(result.outcomes.map((outcome) => outcome.result)).toEqual([
      "accepted",
      "already_used",
    ]);

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.checkedInAt?.getTime()).toBe(now - 10 * 60 * 1000);
  });

  it("reads a code the way the door did, without dashes or case", async () => {
    const { organiser, event, ticket } = await openDoor();

    const result = await applyQueuedScans(organiser, event, [
      queued(ticket.code.replace(/-/g, "").toLowerCase()),
    ]);

    expect(result.accepted).toBe(1);
  });

  it("reports an unknown code without writing a row", async () => {
    const { organiser, event } = await openDoor();

    const result = await applyQueuedScans(organiser, event, [
      queued("ZZZZ-ZZZZ-ZZZZ"),
    ]);

    expect(result.outcomes[0]).toMatchObject({ result: "unknown" });
    expect(await prisma.checkIn.count()).toBe(0);
  });

  it("refuses a ticket that was cancelled while the phone was offline", async () => {
    const { organiser, attendee, event, type } = await openDoor();
    const cancelled = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });

    const result = await applyQueuedScans(organiser, event, [
      queued(cancelled.code),
    ]);

    expect(result.outcomes[0].result).toBe("cancelled");
    const after = await prisma.ticket.findUnique({ where: { id: cancelled.id } });
    expect(after?.status).toBe("cancelled");
    expect(after?.checkedInAt).toBeNull();
  });
});
