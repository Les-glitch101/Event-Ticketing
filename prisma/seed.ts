import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

// Every seeded account shares this password. It is development data only and
// the README lists the accounts and this value for the marker.
const SEED_PASSWORD = "Password123!";
const PASSWORD_COST = 12;
// A public placeholder, so the seeded queue demonstrates the card preview
// without putting a real student card in the repository.
const SEEDED_CARD_IMAGE = "/student-card-placeholder.png";
const MINUTE_MS = 60 * 1000;

// Dates are relative to the seed run, so a fresh database always has an
// upcoming published event on the public list instead of one that has already
// passed. Times are stored in UTC. South Africa is UTC+2, so 19:00 local is
// 17:00Z.
function daysFromNow(days: number, utcHour: number, utcMinute = 0): Date {
  const at = new Date();
  at.setUTCHours(utcHour, utcMinute, 0, 0);
  at.setUTCDate(at.getUTCDate() + days);
  return at;
}

function minutesBefore(date: Date, minutes: number): Date {
  return new Date(date.getTime() - minutes * MINUTE_MS);
}

async function main() {
  // Cleared in dependency order so the script can be run more than once.
  await prisma.checkIn.deleteMany();
  await prisma.refund.deleteMany();
  await prisma.ticket.deleteMany();
  // Payments restrict their ticket type, event and attendee, so they go before
  // any of those rows can be removed.
  await prisma.payment.deleteMany();
  await prisma.ticketType.deleteMany();
  await prisma.event.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = bcrypt.hashSync(SEED_PASSWORD, PASSWORD_COST);

  const admin = await prisma.user.create({
    data: {
      name: "Naledi Khumalo",
      email: "admin@example.com",
      passwordHash,
      emailVerifiedAt: new Date(),
      role: "admin",
    },
  });

  const sipho = await prisma.user.create({
    data: {
      name: "Sipho Dlamini",
      email: "organiser@example.com",
      passwordHash,
      emailVerifiedAt: new Date(),
      role: "organiser",
    },
  });

  const anele = await prisma.user.create({
    data: {
      name: "Anele Mokoena",
      email: "organiser2@example.com",
      passwordHash,
      emailVerifiedAt: new Date(),
      role: "organiser",
    },
  });

  // Thandi is the already-approved student used by the manual booking checks.
  // Karabo has submitted a card and confirmed a student email, so the approval
  // queue has something real in it after a reset.
  const thandi = await prisma.user.create({
    data: {
      name: "Thandi Mokoena",
      email: "attendee@example.com",
      passwordHash,
      emailVerifiedAt: new Date(),
      role: "attendee",
      studentEmail: "thandi@ctutraining.co.za",
      // No card: an approved review deletes it, so the seed matches the rule.
      studentVerificationStatus: "verified",
      studentSubmittedAt: new Date("2026-11-02T09:00:00Z"),
      studentEmailVerifiedAt: new Date("2026-11-02T09:02:00Z"),
      studentVerifiedAt: new Date("2026-11-02T10:00:00Z"),
    },
  });

  const karabo = await prisma.user.create({
    data: {
      name: "Karabo Nkosi",
      email: "attendee2@example.com",
      passwordHash,
      emailVerifiedAt: new Date(),
      role: "attendee",
      studentEmail: "karabo@ctutraining.co.za",
      studentCardImage: SEEDED_CARD_IMAGE,
      studentVerificationStatus: "pending",
      studentSubmittedAt: new Date("2026-11-03T09:00:00Z"),
      studentEmailVerifiedAt: new Date("2026-11-03T09:03:00Z"),
    },
  });

  // Tomorrow evening, so it is always upcoming on the public list.
  const jazz = await prisma.event.create({
    data: {
      organiserId: sipho.id,
      title: "Jazz Night at the Lab",
      venue: "The Lab, Braamfontein",
      location: "1 Juta Street, Braamfontein, Johannesburg",
      description:
        "Two sets from the campus jazz ensemble, with a bar and a courtyard between them.",
      startsAt: daysFromNow(1, 17),
      endsAt: daysFromNow(1, 22),
      capacity: 120,
      status: "published",
    },
  });

  const cup = await prisma.event.create({
    data: {
      organiserId: sipho.id,
      title: "Campus 5-a-side Cup",
      venue: "Sports Hall, Westdene",
      location: "23 Melville Avenue, Westdene, Johannesburg",
      description: "Eight teams, one afternoon, a trophy that has seen things.",
      startsAt: daysFromNow(3, 7),
      endsAt: daysFromNow(3, 12),
      capacity: 40,
      status: "published",
    },
  });

  const festival = await prisma.event.create({
    data: {
      organiserId: anele.id,
      title: "Ideas Festival 2026",
      venue: "Atrium, Main Campus",
      location: "Corner Kingsway and University Road, Auckland Park",
      description:
        "Student talks, a build-off and three rooms of things that nearly worked.",
      startsAt: daysFromNow(6, 8),
      endsAt: daysFromNow(6, 14),
      capacity: 200,
      status: "draft",
    },
  });

  // The two Jazz types add up to the 120 seats exactly; the festival leaves headroom.
  const standard = await prisma.ticketType.create({
    data: { eventId: jazz.id, name: "Standard", priceCents: 12000, quantity: 80 },
  });

  const student = await prisma.ticketType.create({
    data: {
      eventId: jazz.id,
      name: "Student",
      priceCents: 8000,
      quantity: 40,
      requiresStudentVerification: true,
    },
  });

  const player = await prisma.ticketType.create({
    data: { eventId: cup.id, name: "Player", priceCents: 4000, quantity: 40 },
  });

  await prisma.ticketType.create({
    data: { eventId: festival.id, name: "Day pass", priceCents: 9000, quantity: 150 },
  });

  const thandiTicket = await prisma.ticket.create({
    data: {
      eventId: jazz.id,
      ticketTypeId: standard.id,
      attendeeId: thandi.id,
      code: "TIX7K4M9Q2XR",
      pricePaidCents: 12000,
      status: "valid",
      issuedAt: daysFromNow(-1, 9, 12),
    },
  });

  await prisma.ticket.create({
    data: {
      eventId: jazz.id,
      ticketTypeId: standard.id,
      attendeeId: thandi.id,
      code: "TIX3P8N5W6QD",
      pricePaidCents: 12000,
      status: "cancelled",
      issuedAt: daysFromNow(-1, 9, 14),
    },
  });

  // A ticket that has already been through the door, so the dashboard has
  // something real to count before the door staff scan anything.
  const karaboTicket = await prisma.ticket.create({
    data: {
      eventId: jazz.id,
      ticketTypeId: student.id,
      attendeeId: karabo.id,
      code: "TIX9J2H6R4TB",
      pricePaidCents: 8000,
      status: "used",
      issuedAt: daysFromNow(-1, 15, 40),
      // Inside the door window of the seeded Jazz Night, so the dashboard has
      // a real scan to count before the demo scans anything.
      checkedInAt: minutesBefore(jazz.startsAt, 90),
      checkedInById: sipho.id,
    },
  });

  await prisma.ticket.create({
    data: {
      eventId: cup.id,
      ticketTypeId: player.id,
      attendeeId: karabo.id,
      code: "TIX5B8V3Y7LC",
      pricePaidCents: 4000,
      status: "valid",
      issuedAt: daysFromNow(-1, 15, 45),
    },
  });

  // One accepted scan, then a second attempt six minutes later by another
  // volunteer. The log keeps both, which is what the door flow is built on.
  await prisma.checkIn.create({
    data: {
      ticketId: karaboTicket.id,
      scannedById: sipho.id,
      scannedAt: minutesBefore(jazz.startsAt, 90),
      result: "accepted",
    },
  });

  await prisma.checkIn.create({
    data: {
      ticketId: karaboTicket.id,
      scannedById: anele.id,
      scannedAt: minutesBefore(jazz.startsAt, 84),
      result: "already_used",
    },
  });

  const counts = {
    users: await prisma.user.count(),
    events: await prisma.event.count(),
    ticketTypes: await prisma.ticketType.count(),
    tickets: await prisma.ticket.count(),
    checkIns: await prisma.checkIn.count(),
  };

  console.log("Seeded:", counts);
  console.log("Admin:", admin.email, "| Organiser:", sipho.email);
  console.log("Attendee:", thandiTicket.code, "belongs to", thandi.name);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
