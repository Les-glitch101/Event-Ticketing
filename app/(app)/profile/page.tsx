import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { countEvents, countUsers } from "@/lib/admin";
import {
  bankDetailsWaitSeconds,
  pendingBankDetails,
  savedBankAccount,
} from "@/lib/bank-accounts";
import { maskAccount } from "@/lib/bank-rules";
import { formatDate, formatWhen } from "@/lib/datetime";
import { listMyEvents } from "@/lib/events";
import { maskEmail } from "@/lib/otp";
import { pendingPhoneChange, phoneChangeWaitSeconds } from "@/lib/phone-change";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import {
  STUDENT_STATUS,
  STUDENT_STATUS_CLASS,
  countPendingStudentVerifications,
  studentEmailResendWaitSeconds,
  studentStatusLabel,
  type StudentVerificationStatus,
} from "@/lib/student-verification";
import { listMyTickets } from "@/lib/tickets";

import { BankCodeForm, BankDetailsForm } from "@/components/bank-details-form";

import {
  PhoneChangeCodeForm,
  StudentEmailCodeForm,
  StudentVerificationForm,
  UpdatePhoneForm,
} from "./profile-forms";

export const metadata: Metadata = {
  title: "Your profile | Event Ticketing",
};

const ROLE_LABEL: Record<string, string> = {
  attendee: "Attendee",
  organiser: "Organiser",
  admin: "Admin",
};

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ bankSaved?: string; draft?: string; phoneSaved?: string }>;
}) {
  const { bankSaved, draft, phoneSaved } = await searchParams;
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      phone: true,
      createdAt: true,
      emailVerifiedAt: true,
      studentEmail: true,
      studentVerificationStatus: true,
      studentEmailVerifiedAt: true,
      studentVerifiedAt: true,
      studentRejectionReason: true,
      studentEmailVerification: {
        select: { email: true, createdAt: true, previewCode: true },
      },
    },
  });

  // Each role gets its own panel, and only the panel it can use: student
  // verification belongs to attendees, and the admin counters need an admin.
  const attendee = user.role === "attendee";
  const organiser = user.role === "organiser";
  const admin = user.role === "admin";

  const phone = account?.phone ?? null;
  // Cancelling or an expired code clears the pending row, so this falls back to
  // the number form with whatever was last typed already in the field.
  const { pending: change, expiredDropped } = await pendingPhoneChange(user.id);
  // The flag is only trusted on its own value, and only while no new change is
  // waiting: once a code is pending, "updated" would describe the previous one.
  const phoneSavedNotice = phoneSaved === "1" && !change;
  const phoneWaitSeconds = change ? await phoneChangeWaitSeconds(user.id) : 0;
  // Written only when lib/email.ts took the development preview path.
  const phonePreviewCode =
    process.env.NODE_ENV === "production" ? null : (change?.previewCode ?? null);
  const savedBank = await savedBankAccount(user.id);
  const { pending: bankPending, expiredDropped: bankExpiredDropped } =
    await pendingBankDetails(user.id);
  const bankWaitSeconds = bankPending
    ? await bankDetailsWaitSeconds(user.id)
    : 0;
  // The flag is only trusted while nothing new is waiting, for the same
  // reason as the cell number: "saved" must describe the current details.
  const bankSavedNotice = bankSaved === "1" && !bankPending;
  const bankPreviewCode =
    process.env.NODE_ENV === "production"
      ? null
      : (bankPending?.previewCode ?? null);
  const verified = Boolean(account?.emailVerifiedAt);
  const studentStatus = (account?.studentVerificationStatus ??
    STUDENT_STATUS.unverified) as StudentVerificationStatus;
  const studentApproved = studentStatus === STUDENT_STATUS.verified;
  const emailPending = studentStatus === STUDENT_STATUS.emailPending;
  const waitingForReview = studentStatus === STUDENT_STATUS.pending;
  const waitSeconds =
    emailPending && account?.studentEmailVerification
      ? await studentEmailResendWaitSeconds(user.id)
      : 0;

  // This value only exists when lib/email.ts took the development preview path;
  // production never writes it, and the check here is belt and braces.
  const previewCode =
    process.env.NODE_ENV === "production"
      ? null
      : (account?.studentEmailVerification?.previewCode ?? null);

  const now = new Date();
  const tickets = attendee ? await listMyTickets(user) : [];
  const ticketCount = (status: string) =>
    tickets.filter((ticket) => ticket.status === status).length;
  // listMyTickets is ordered by start time, so the first valid ticket still ahead
  // is the next event this person is going to.
  const nextTicket = tickets.find(
    (ticket) => ticket.status === "valid" && ticket.event.endsAt >= now,
  );

  const events = organiser ? await listMyEvents(user) : [];
  // Only the total is shown, and an organiser owns every event here, so one count
  // covers what the organiser list needs a per-event group for.
  const soldTotal = organiser
    ? await prisma.ticket.count({
        where: {
          event: { organiserId: user.id },
          status: { in: ["valid", "used"] },
        },
      })
    : 0;
  // An event is ahead while it is still running, the same rule the organiser
  // list uses, so "next to run" never points at a door that has closed.
  const nextEvent = events
    .filter((event) => event.endsAt >= now && event.status !== "cancelled")
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];

  const adminCounts = admin
    ? {
        accounts: await countUsers(user),
        events: await countEvents(user),
        students: await countPendingStudentVerifications(user),
      }
    : null;

  return (
    <main className="page">
      <p className="eyebrow">Your account</p>
      <h1>Your profile</h1>
      <p className="lede">
        Your account details, how to reach you, and a summary of what your role
        can do here.
      </p>

      <div className="profile-layout">
        <div className="profile-column">
          <section className="panel">
            <div className="panel-head">
              <h2>{user.name}</h2>
              <span className="tag">{ROLE_LABEL[user.role] ?? user.role}</span>
            </div>
            <p className="event-meta">{user.email}</p>
            <p className="hint">
              {verified ? (
                <span className="tag">Email verified</span>
              ) : (
                <span className="tag">Email not verified</span>
              )}
              {account ? `Member since ${formatDate(account.createdAt)}` : null}
            </p>
          </section>

          <section className="panel">
            <h2>Cell number</h2>
            <p className="event-meta">
              {phone ?? "No number saved yet."}
            </p>
            <p className="hint">
              Contact information only: it is not used to sign in, and changing
              it is confirmed by a code sent to your account email.
            </p>

            {phoneSavedNotice ? (
              <p className="notice" role="status">
                Your cell number is updated.
              </p>
            ) : null}

            {change ? (
              <PhoneChangeCodeForm
                pendingPhone={change.phone}
                maskedEmail={maskEmail(user.email)}
                previewCode={phonePreviewCode}
                waitSeconds={phoneWaitSeconds}
              />
            ) : (
              <>
                {expiredDropped ? (
                  <p className="notice" role="status">
                    The last code expired, so that number was not saved. Enter
                    it again below.
                  </p>
                ) : null}
                <UpdatePhoneForm defaultPhone={draft ?? phone} />
              </>
            )}
          </section>

          {admin ? null : (
            <section className="panel">
              <div className="panel-head">
                <h2>{attendee ? "Payment account" : "Payout account"}</h2>
                <span className="tag">
                  {savedBank
                    ? maskAccount(savedBank.bankName, savedBank.accountLast4)
                    : "Not saved"}
                </span>
              </div>
              <p className="hint">
                {attendee
                  ? "The bank account the simulated ticket debit comes from."
                  : "Where a settlement would go once ticket sales close at the event's start."}{" "}
                Only the last four digits are stored, and saving a change is
                confirmed by a code sent to your account email.
              </p>

              {bankSavedNotice ? (
                <p className="notice" role="status">
                  Your banking details are saved.
                </p>
              ) : null}

              {bankPending ? (
                <BankCodeForm
                  bankName={bankPending.bankName}
                  accountLast4={bankPending.accountLast4}
                  maskedEmail={maskEmail(user.email)}
                  previewCode={bankPreviewCode}
                  waitSeconds={bankWaitSeconds}
                />
              ) : (
                <>
                  {bankExpiredDropped ? (
                    <p className="notice" role="status">
                      The last code expired, so those details were not saved.
                    </p>
                  ) : null}
                  <BankDetailsForm saved={savedBank} />
                </>
              )}
            </section>
          )}

          <section className="panel">
            <h2>Password</h2>
            <p className="hint">
              A reset code goes to {user.email}. Setting a new password signs out
              every other device.
            </p>
            <div className="actions">
              <Link className="btn btn-quiet" href="/forgot-password">
                Reset password
              </Link>
            </div>
          </section>
        </div>

        <div className="profile-column">
          {attendee ? (
            <>
              <section className="panel">
                <div className="panel-head">
                  <h2>Student verification</h2>
                  <span
                    className={STUDENT_STATUS_CLASS[studentStatus] ?? "tag"}
                  >
                    {studentStatusLabel(studentStatus)}
                  </span>
                </div>
                <p className="hint">
                  Student-priced tickets need a student card photo and a
                  confirmed student email, followed by an admin review.
                </p>

                {account?.studentEmail ? (
                  <p className="event-meta">
                    Student email: <code>{account.studentEmail}</code>
                    {account.studentEmailVerifiedAt ? " · confirmed" : ""}
                    {studentApproved && account.studentVerifiedAt
                      ? ` · approved ${formatDate(account.studentVerifiedAt)}`
                      : ""}
                  </p>
                ) : null}

                {studentApproved ? (
                  <p className="notice">
                    Your student status is verified. Student tickets can be
                    reserved at checkout.
                  </p>
                ) : emailPending && account?.studentEmail ? (
                  <StudentEmailCodeForm
                    maskedEmail={maskEmail(account.studentEmail)}
                    previewCode={previewCode}
                    waitSeconds={waitSeconds}
                  />
                ) : waitingForReview ? (
                  <p className="notice">
                    Your student email is confirmed and your card is waiting for
                    an admin to approve it.
                  </p>
                ) : (
                  <>
                    {studentStatus === STUDENT_STATUS.rejected ? (
                      <p className="form-error" role="alert">
                        Your student verification was not approved
                        {account?.studentRejectionReason
                          ? `: ${account.studentRejectionReason}`
                          : "."}{" "}
                        Submit a new card photo and student email below.
                      </p>
                    ) : null}
                    <StudentVerificationForm
                      currentEmail={account?.studentEmail ?? null}
                    />
                  </>
                )}
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h2>Your tickets</h2>
                  <Link className="btn btn-quiet btn-small" href="/tickets">
                    All tickets
                  </Link>
                </div>
                <div className="stat-grid">
                  <div className="stat">
                    <p className="stat-label">Valid</p>
                    <p className="stat-value">{ticketCount("valid")}</p>
                    <p className="stat-note">ready to scan at the door</p>
                  </div>
                  <div className="stat">
                    <p className="stat-label">Used</p>
                    <p className="stat-value">{ticketCount("used")}</p>
                    <p className="stat-note">already let you in</p>
                  </div>
                  <div className="stat">
                    <p className="stat-label">Cancelled</p>
                    <p className="stat-value">{ticketCount("cancelled")}</p>
                    <p className="stat-note">no longer valid</p>
                  </div>
                </div>
                <p className="hint">
                  {nextTicket
                    ? `Next: ${nextTicket.event.title} · ${formatWhen(
                        nextTicket.event.startsAt,
                      )}`
                    : "Nothing booked ahead. Published events are on the home page."}
                </p>
              </section>
            </>
          ) : null}

          {organiser ? (
            <section className="panel">
              <div className="panel-head">
                <h2>Your events</h2>
                <Link className="btn btn-quiet btn-small" href="/organiser">
                  All events
                </Link>
              </div>
              <div className="stat-grid">
                <div className="stat">
                  <p className="stat-label">Drafts</p>
                  <p className="stat-value">
                    {events.filter((event) => event.status === "draft").length}
                  </p>
                  <p className="stat-note">not visible to attendees</p>
                </div>
                <div className="stat">
                  <p className="stat-label">Published</p>
                  <p className="stat-value">
                    {events.filter((event) => event.status === "published").length}
                  </p>
                  <p className="stat-note">on sale now</p>
                </div>
                <div className="stat">
                  <p className="stat-label">Tickets sold</p>
                  <p className="stat-value">{soldTotal}</p>
                  <p className="stat-note">across every event</p>
                </div>
              </div>
              <p className="hint">
                {nextEvent
                  ? `Next to run: ${nextEvent.title} · ${formatWhen(nextEvent.startsAt)}`
                  : "Nothing scheduled ahead. Create an event to get started."}
              </p>
              <div className="actions">
                <Link className="btn" href="/organiser/events/new">
                  New event
                </Link>
              </div>
            </section>
          ) : null}

          {admin && adminCounts ? (
            <section className="panel">
              <div className="panel-head">
                <h2>Admin overview</h2>
                <Link className="btn btn-quiet btn-small" href="/admin">
                  Accounts and events
                </Link>
              </div>
              <div className="stat-grid">
                <div className="stat">
                  <p className="stat-label">Accounts</p>
                  <p className="stat-value">{adminCounts.accounts}</p>
                  <p className="stat-note">attendees, organisers and admins</p>
                </div>
                <div className="stat">
                  <p className="stat-label">Events</p>
                  <p className="stat-value">{adminCounts.events}</p>
                  <p className="stat-note">every organiser&apos;s</p>
                </div>
                <div className="stat">
                  <p className="stat-label">Awaiting review</p>
                  <p className="stat-value">{adminCounts.students}</p>
                  <p className="stat-note">student cards to check</p>
                </div>
              </div>
              <p className="hint">
                Roles and deactivation are changed on the admin screen; an admin
                cannot change their own role.
              </p>
              <div className="actions">
                <Link className="btn btn-quiet" href="/admin/students">
                  Student approvals
                </Link>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </main>
  );
}
