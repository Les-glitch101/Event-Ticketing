import { beforeEach, describe, expect, it } from "vitest";

import {
  ADMIN_PAGE_SIZE,
  cancelEventAsAdmin,
  countEvents,
  countUsers,
  listAllEvents,
  listUsers,
  setUserActive,
  setUserRole,
} from "@/lib/admin";
import { cancelEvent, findPublicEvent } from "@/lib/events";
import { findActiveUser } from "@/lib/session";

import {
  makeEvent,
  makeTicket,
  makeType,
  makeUser,
  prisma,
  resetDb,
} from "./helpers";

beforeEach(async () => {
  await resetDb();
});

describe("admin screens are for admins (US-22, US-23)", () => {
  it("refuses an attendee", async () => {
    const attendee = await makeUser("attendee");
    const other = await makeUser("attendee");

    await expect(listUsers(attendee)).rejects.toThrow(/Only an admin/);
    await expect(
      setUserRole(attendee, other.id, "organiser"),
    ).rejects.toThrow(/Only an admin/);
    await expect(setUserActive(attendee, other.id, false)).rejects.toThrow(
      /Only an admin/,
    );
    await expect(cancelEventAsAdmin(attendee, "any")).rejects.toThrow(
      /Only an admin/,
    );
  });

  it("refuses an organiser too", async () => {
    const organiser = await makeUser("organiser");
    const other = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });

    await expect(setUserRole(organiser, other.id, "admin")).rejects.toThrow(
      /Only an admin/,
    );
    await expect(cancelEventAsAdmin(organiser, event.id)).rejects.toThrow(
      /Only an admin/,
    );

    const still = await prisma.event.findUnique({ where: { id: event.id } });
    expect(still?.status).toBe("published");
  });
});

describe("changing a role (US-22)", () => {
  it("saves the new role", async () => {
    const admin = await makeUser("admin");
    const attendee = await makeUser("attendee");

    await setUserRole(admin, attendee.id, "organiser");

    const updated = await prisma.user.findUnique({ where: { id: attendee.id } });
    expect(updated?.role).toBe("organiser");
  });

  it("refuses a role the system does not have", async () => {
    const admin = await makeUser("admin");
    const attendee = await makeUser("attendee");

    await expect(
      setUserRole(admin, attendee.id, "superuser"),
    ).rejects.toThrow(/not a role/);

    const unchanged = await prisma.user.findUnique({
      where: { id: attendee.id },
    });
    expect(unchanged?.role).toBe("attendee");
  });

  it("refuses a user that does not exist", async () => {
    const admin = await makeUser("admin");
    await expect(setUserRole(admin, "no-such-user", "organiser")).rejects.toThrow(
      /does not exist/,
    );
  });

  it("refuses an admin changing their own role", async () => {
    const admin = await makeUser("admin");

    await expect(setUserRole(admin, admin.id, "attendee")).rejects.toThrow(
      /your own role/,
    );

    const unchanged = await prisma.user.findUnique({ where: { id: admin.id } });
    expect(unchanged?.role).toBe("admin");
  });
});

describe("deactivating an account (US-22)", () => {
  it("stops the account being accepted as a session", async () => {
    const admin = await makeUser("admin");
    const attendee = await makeUser("attendee");

    expect(await findActiveUser(attendee.id)).not.toBeNull();

    await setUserActive(admin, attendee.id, false);
    expect(await findActiveUser(attendee.id)).toBeNull();

    // The row is still there, which is why the tickets and scans it points at
    // still resolve.
    expect(await prisma.user.findUnique({ where: { id: attendee.id } })).not.toBeNull();

    await setUserActive(admin, attendee.id, true);
    expect(await findActiveUser(attendee.id)).not.toBeNull();
  });

  it("refuses an admin deactivating themselves", async () => {
    const admin = await makeUser("admin");

    await expect(setUserActive(admin, admin.id, false)).rejects.toThrow(
      /your own account/,
    );

    const unchanged = await prisma.user.findUnique({ where: { id: admin.id } });
    expect(unchanged?.isActive).toBe(true);
  });
});

describe("cancelling any event (US-23)", () => {
  it("cancels another organiser's event and its valid tickets", async () => {
    const admin = await makeUser("admin");
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, {
      status: "published",
      startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
    const type = await makeType(event.id, { quantity: 10 });

    const valid = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
    });
    const used = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "used",
    });

    await cancelEventAsAdmin(admin, event.id);

    const cancelled = await prisma.event.findUnique({ where: { id: event.id } });
    expect(cancelled?.status).toBe("cancelled");

    const rows = await prisma.ticket.findMany({
      where: { eventId: event.id },
      select: { id: true, status: true },
    });
    const status = new Map(rows.map((row) => [row.id, row.status]));

    // A valid ticket stops working at the door; a used one is a record of a
    // person being let in, so it stays used.
    expect(status.get(valid.id)).toBe("cancelled");
    expect(status.get(used.id)).toBe("used");

    // And it leaves the public list, because the public lookup is status-gated.
    expect(await findPublicEvent(event.id)).toBeNull();
  });

  it("can be asked twice without changing anything the second time", async () => {
    const admin = await makeUser("admin");
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, { status: "published" });

    await cancelEventAsAdmin(admin, event.id);
    await cancelEventAsAdmin(admin, event.id);

    const cancelled = await prisma.event.findUnique({ where: { id: event.id } });
    expect(cancelled?.status).toBe("cancelled");
  });

  it("still lets an organiser cancel their own event", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, { status: "published" });

    await cancelEvent(organiser, event.id);

    const cancelled = await prisma.event.findUnique({ where: { id: event.id } });
    expect(cancelled?.status).toBe("cancelled");
  });
});

describe("listings", () => {
  it("lists users and every organiser's events", async () => {
    const admin = await makeUser("admin");
    const one = await makeUser("organiser");
    const two = await makeUser("organiser");
    await makeEvent(one, { title: "One", status: "published" });
    await makeEvent(two, { title: "Two", status: "draft" });

    const users = await listUsers(admin);
    expect(users.map((user) => user.role)).toContain("admin");
    expect(users).toHaveLength(3);

    const events = await listAllEvents(admin);
    expect(events.map((event) => event.title).sort()).toEqual(["One", "Two"]);
  });

  it("counts sold seats in the query and leaves cancelled tickets out", async () => {
    const admin = await makeUser("admin");
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });
    const type = await makeType(event.id, { quantity: 10 });

    await makeTicket({ eventId: event.id, ticketTypeId: type.id, attendeeId: attendee.id });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "used",
    });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });

    const [row] = await listAllEvents(admin);
    expect(row._count.tickets).toBe(2);
    // The ticket rows themselves are not part of the listing any more.
    expect("tickets" in row).toBe(false);
  });

  it("pages both tables instead of returning everything", async () => {
    const admin = await makeUser("admin");
    const organiser = await makeUser("organiser");

    // Eleven more accounts, so the second page has three of thirteen.
    await prisma.user.createMany({
      data: Array.from({ length: ADMIN_PAGE_SIZE + 1 }, (_, index) => ({
        name: `Person ${String(index).padStart(2, "0")}`,
        email: `person${index}@test.local`,
        passwordHash: "not-a-real-hash",
      })),
    });
    for (let index = 0; index <= ADMIN_PAGE_SIZE; index += 1) {
      await makeEvent(organiser, { title: `Event ${String(index).padStart(2, "0")}` });
    }

    expect(await countUsers(admin)).toBe(ADMIN_PAGE_SIZE + 3);
    expect(await listUsers(admin, 0)).toHaveLength(ADMIN_PAGE_SIZE);
    expect(await listUsers(admin, 1)).toHaveLength(3);
    // A page past the end is empty rather than an error; the page itself falls
    // back to the last page.
    expect(await listUsers(admin, 5)).toHaveLength(0);

    expect(await countEvents(admin)).toBe(ADMIN_PAGE_SIZE + 1);
    const first = await listAllEvents(admin, 0);
    const second = await listAllEvents(admin, 1);
    expect(first).toHaveLength(ADMIN_PAGE_SIZE);
    expect(second).toHaveLength(1);
    expect(first.map((event) => event.id)).not.toContain(second[0].id);
  });
});
