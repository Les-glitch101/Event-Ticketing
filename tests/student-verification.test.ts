import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { payReservation, reserveTickets } from "@/lib/booking";
import { addTicketType, updateTicketType } from "@/lib/events";
import {
  countPendingStudentVerifications,
  detectStudentCardType,
  listPendingStudentVerifications,
  reviewStudentVerification,
  submitStudentCardAndEmail,
  verifyStudentEmailCode,
} from "@/lib/student-verification";

import type { SessionUser } from "@/lib/session";

import { makeEvent, makeType, makeUser, prisma, resetDb } from "./helpers";

const PAYER = { bankName: "FNB", accountLast4: "1234" };

const CARD_IMAGE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const STUDENT_EMAIL = "student@ctutraining.co.za";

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

async function studentEvent() {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const admin = await makeUser("admin");
  const event = await makeEvent(organiser, {
    status: "published",
    capacity: 10,
  });
  const type = await makeType(event.id, {
    name: "Student",
    priceCents: 8_000,
    quantity: 5,
    requiresStudentVerification: true,
  });
  return { organiser, attendee, admin, event, type };
}

async function startVerification(
  attendee: SessionUser,
  studentEmail = STUDENT_EMAIL,
) {
  await submitStudentCardAndEmail(attendee, {
    studentEmail,
    cardImage: CARD_IMAGE,
  });
  const record = await prisma.studentEmailVerification.findUniqueOrThrow({
    where: { userId: attendee.id },
  });
  expect(record.previewCode).toMatch(/^\d{6}$/);
  return record.previewCode!;
}

async function confirmVerification(
  attendee: SessionUser,
  studentEmail = STUDENT_EMAIL,
) {
  const code = await startVerification(attendee, studentEmail);
  await expect(verifyStudentEmailCode(attendee.id, code)).resolves.toEqual({
    ok: true,
  });
}

describe("student verification", () => {
  it("needs a card, a confirmed student email and admin approval", async () => {
    const { admin, attendee, event, type } = await studentEvent();

    await expect(
      reserveTickets(attendee, event.id, type.id, 1),
    ).rejects.toThrow(/student card and a confirmed student email/);
    expect(await prisma.payment.count()).toBe(0);

    const code = await startVerification(attendee);

    await expect(
      reserveTickets(attendee, event.id, type.id, 1),
    ).rejects.toThrow(/Confirm the code sent to your student email/);
    expect(await listPendingStudentVerifications(admin)).toHaveLength(0);

    const wrong = code === "000000" ? "000001" : "000000";
    await expect(verifyStudentEmailCode(attendee.id, wrong)).resolves.toMatchObject({
      ok: false,
    });
    await expect(verifyStudentEmailCode(attendee.id, code)).resolves.toEqual({
      ok: true,
    });

    const pending = await listPendingStudentVerifications(admin);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      id: attendee.id,
      studentEmail: STUDENT_EMAIL,
      studentCardImage: CARD_IMAGE,
    });

    await expect(
      reserveTickets(attendee, event.id, type.id, 1),
    ).rejects.toThrow(/waiting for admin approval/);

    await reviewStudentVerification(admin, attendee.id, "approved");
    expect(await listPendingStudentVerifications(admin)).toHaveLength(0);

    await expect(
      reserveTickets(attendee, event.id, type.id, 1),
    ).resolves.toHaveProperty("reference");
    expect(
      (
        await prisma.user.findUnique({
          where: { id: attendee.id },
          select: { studentVerificationStatus: true },
        })
      )?.studentVerificationStatus,
    ).toBe("verified");
  });

  it("drops the card photo once the review is decided", async () => {
    const { admin, attendee } = await studentEvent();
    await confirmVerification(attendee);

    const pending = await listPendingStudentVerifications(admin);
    expect(pending[0].studentCardImage).toBe(CARD_IMAGE);

    await reviewStudentVerification(admin, attendee.id, "approved");

    const approved = await prisma.user.findUniqueOrThrow({
      where: { id: attendee.id },
      select: { studentVerificationStatus: true, studentCardImage: true },
    });
    expect(approved.studentVerificationStatus).toBe("verified");
    expect(approved.studentCardImage).toBeNull();
  });

  it("limits the queue and the review to an admin", async () => {
    const { organiser, attendee, admin } = await studentEvent();
    await confirmVerification(attendee);

    await expect(
      listPendingStudentVerifications(organiser),
    ).rejects.toThrow(/Only an admin/);
    await expect(
      listPendingStudentVerifications(attendee),
    ).rejects.toThrow(/Only an admin/);
    await expect(
      reviewStudentVerification(organiser, attendee.id, "approved"),
    ).rejects.toThrow(/Only an admin/);
    await expect(
      reviewStudentVerification(attendee, attendee.id, "approved"),
    ).rejects.toThrow(/Only an admin/);
    await expect(listPendingStudentVerifications(admin)).resolves.toHaveLength(1);

    await reviewStudentVerification(admin, attendee.id, "approved");
    expect(
      (
        await prisma.user.findUnique({
          where: { id: attendee.id },
          select: { studentVerificationStatus: true },
        })
      )?.studentVerificationStatus,
    ).toBe("verified");
  });

  it("rejects a card with a reason, then allows a corrected resubmission", async () => {
    const { admin, attendee, event, type } = await studentEvent();
    await confirmVerification(attendee, "wrong@ctutraining.co.za");

    await expect(
      reviewStudentVerification(admin, attendee.id, "rejected"),
    ).rejects.toThrow(/short reason/);

    await reviewStudentVerification(
      admin,
      attendee.id,
      "rejected",
      "The name on the card does not match the account.",
    );

    const rejected = await prisma.user.findUniqueOrThrow({
      where: { id: attendee.id },
      select: {
        studentRejectionReason: true,
        studentReviewedById: true,
        studentReviewedAt: true,
        studentCardImage: true,
      },
    });
    expect(rejected.studentRejectionReason).toMatch(/name on the card/);
    expect(rejected.studentReviewedById).toBe(admin.id);
    expect(rejected.studentReviewedAt).toBeInstanceOf(Date);
    // A decision ends the reason to hold the photo.
    expect(rejected.studentCardImage).toBeNull();

    await expect(
      reserveTickets(attendee, event.id, type.id, 1),
    ).rejects.toThrow(/was not approved/);

    await confirmVerification(attendee, "correct@ctutraining.co.za");
    expect(await listPendingStudentVerifications(admin)).toHaveLength(1);
    expect(
      (
        await prisma.user.findUniqueOrThrow({
          where: { id: attendee.id },
          select: {
            studentRejectionReason: true,
            studentReviewedAt: true,
          },
        })
      ).studentRejectionReason,
    ).toBeNull();
    await reviewStudentVerification(admin, attendee.id, "approved");
    await expect(
      reserveTickets(attendee, event.id, type.id, 1),
    ).resolves.toHaveProperty("reference");
  });

  it("rechecks the approval at payment and releases an invalid hold", async () => {
    const { admin, attendee, event, type } = await studentEvent();
    await confirmVerification(attendee);
    await reviewStudentVerification(admin, attendee.id, "approved");
    const { reference } = await reserveTickets(
      attendee,
      event.id,
      type.id,
      1,
    );

    await prisma.user.update({
      where: { id: attendee.id },
      data: { studentVerificationStatus: "rejected" },
    });

    await expect(payReservation(attendee, reference, PAYER)).rejects.toThrow(
      /was not approved/,
    );
    expect(
      (
        await prisma.payment.findUnique({
          where: { reference },
          select: { status: true },
        })
      )?.status,
    ).toBe("failed");
    expect(await prisma.ticket.count()).toBe(0);
  });

  // The profile page hides the student section from organisers and admins. That
  // is a courtesy; this is the rule it relies on.
  it("refuses student verification from a role that never uses it", async () => {
    const organiser = await makeUser("organiser");

    await expect(
      submitStudentCardAndEmail(organiser, {
        studentEmail: STUDENT_EMAIL,
        cardImage: CARD_IMAGE,
      }),
    ).rejects.toThrow(/Only attendees need student verification/);
  });

  it("links one student email to only one account", async () => {
    const { attendee } = await studentEvent();
    const other = await makeUser("attendee");

    await startVerification(attendee);
    await expect(
      submitStudentCardAndEmail(other, {
        studentEmail: STUDENT_EMAIL,
        cardImage: CARD_IMAGE,
      }),
    ).rejects.toThrow(/already linked to another account/);

    // The friendly check is not the guarantee. The unique index is, so even a
    // direct write that bypasses the function cannot link the address twice.
    await expect(
      prisma.user.update({
        where: { id: other.id },
        data: { studentEmail: STUDENT_EMAIL },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("caps wrong student-email attempts even when they arrive together", async () => {
    const { attendee } = await studentEvent();
    const code = await startVerification(attendee);
    const wrong = code === "000000" ? "000001" : "000000";

    await Promise.all(
      Array.from({ length: 6 }, () => verifyStudentEmailCode(attendee.id, wrong)),
    );

    await expect(
      verifyStudentEmailCode(attendee.id, code),
    ).resolves.toMatchObject({ ok: false, error: /Too many attempts/ });
    const record = await prisma.studentEmailVerification.findUniqueOrThrow({
      where: { userId: attendee.id },
      select: { attempts: true },
    });
    expect(record.attempts).toBeGreaterThanOrEqual(5);
  });

  it("recognises real image signatures and rejects other bytes", () => {
    const png = Buffer.from(CARD_IMAGE.split(",")[1], "base64");
    expect(detectStudentCardType(png)).toBe("image/png");
    expect(detectStudentCardType(Buffer.from([0xff, 0xd8, 0xff, 0xdb]))).toBe(
      "image/jpeg",
    );
    expect(
      detectStudentCardType(Buffer.from("RIFF0000WEBP", "ascii")),
    ).toBe("image/webp");
    expect(detectStudentCardType(Buffer.from("not an image"))).toBeNull();
  });

  it("keeps a deactivated account out of the review queue", async () => {
    const admin = await makeUser("admin");
    const active = await makeUser("attendee");
    const deactivated = await makeUser("attendee");

    for (const person of [active, deactivated]) {
      await prisma.user.update({
        where: { id: person.id },
        data: {
          studentEmail: `${person.id}@ctutraining.co.za`,
          studentCardImage: CARD_IMAGE,
          studentVerificationStatus: "pending",
          studentSubmittedAt: new Date(),
          studentEmailVerifiedAt: new Date(),
          isActive: person.id !== deactivated.id,
        },
      });
    }

    // A deactivated account cannot sign in or book, so approving it would be
    // work with no outcome; the count must match the list either way.
    expect(await countPendingStudentVerifications(admin)).toBe(1);
    const queue = await listPendingStudentVerifications(admin);
    expect(queue.map((row) => row.id)).toEqual([active.id]);
  });

  it("paginates the admin queue instead of loading every card", async () => {
    const admin = await makeUser("admin");
    for (let index = 0; index < 11; index += 1) {
      await prisma.user.create({
        data: {
          name: `Pending ${index}`,
          email: `pending${index}@test.local`,
          passwordHash: "not-a-real-hash",
          emailVerifiedAt: new Date(),
          role: "attendee",
          studentEmail: `student${index}@ctutraining.co.za`,
          studentCardImage: CARD_IMAGE,
          studentVerificationStatus: "pending",
          studentSubmittedAt: new Date(Date.now() + index),
          studentEmailVerifiedAt: new Date(),
        },
      });
    }

    expect(await countPendingStudentVerifications(admin)).toBe(11);
    expect(await listPendingStudentVerifications(admin, 0)).toHaveLength(10);
    expect(await listPendingStudentVerifications(admin, 1)).toHaveLength(1);
  });

  it("stores the requirement on the ticket type", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, {
      status: "draft",
      capacity: 10,
    });

    await addTicketType(organiser, event.id, {
      name: "Student",
      priceCents: 8_000,
      quantity: 5,
      requiresStudentVerification: true,
    });
    let type = await prisma.ticketType.findFirstOrThrow({
      where: { eventId: event.id },
    });
    expect(type.requiresStudentVerification).toBe(true);

    await updateTicketType(organiser, event.id, type.id, {
      name: "Student",
      priceCents: 8_000,
      quantity: 5,
      requiresStudentVerification: false,
    });
    type = await prisma.ticketType.findUniqueOrThrow({ where: { id: type.id } });
    expect(type.requiresStudentVerification).toBe(false);
  });

  it("does not gate a non-student ticket type", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, {
      status: "published",
      capacity: 5,
    });
    const type = await makeType(event.id, { name: "Standard", quantity: 5 });

    await expect(
      reserveTickets(attendee, event.id, type.id, 1),
    ).resolves.toHaveProperty("reference");
  });
});
