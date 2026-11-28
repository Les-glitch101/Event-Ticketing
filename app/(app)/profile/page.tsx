import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { formatDate, formatWhen } from "@/lib/datetime";
import { maskAccount } from "@/lib/bank-rules";
import { savedBankAccount } from "@/lib/bank-accounts";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import {
  STUDENT_STATUS,
  studentStatusLabel,
  type StudentVerificationStatus,
} from "@/lib/student-verification";
import { listMyTickets } from "@/lib/tickets";

export const metadata: Metadata = {
  title: "Your profile | Event Ticketing",
};

const ROLE_LABEL: Record<string, string> = {
  attendee: "Attendee",
  organiser: "Organiser",
  admin: "Admin",
};

// The profile is an index, not a form: it says who the account belongs to and
// then lists each thing that can be changed as a row that opens its own page.
// One long column of forms pushed the thing someone came for below the fold,
// and on a desktop the second column read as an unrelated sidebar.
export default async function ProfilePage() {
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
      studentVerificationStatus: true,
    },
  });

  const attendee = user.role === "attendee";
  const organiser = user.role === "organiser";
  const admin = user.role === "admin";
  const verified = Boolean(account?.emailVerifiedAt);
  const savedBank = admin ? null : await savedBankAccount(user.id);
  const studentStatus = (account?.studentVerificationStatus ??
    STUDENT_STATUS.unverified) as StudentVerificationStatus;

  const tickets = attendee ? await listMyTickets(user) : [];
  const now = new Date();
  const ticketCount = (status: string) =>
    tickets.filter((ticket) => ticket.status === status).length;
  // listMyTickets is ordered by start time, so the first valid ticket still ahead
  // is the next event this person is going to.
  const nextTicket = tickets.find(
    (ticket) => ticket.status === "valid" && ticket.event.endsAt >= now,
  );

  return (
    <main className="page">
      <p className="eyebrow">Your account</p>
      <h1>Your profile</h1>
      <p className="lede">
        Who this account belongs to, and where each of its details is changed.
      </p>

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
        <h2>Settings</h2>
        <div className="settings-list">
          <Link className="settings-row" href="/profile/cell-number">
            <span className="settings-row-text">
              <span className="settings-row-label">Cell number</span>
              <span className="settings-row-value">
                {account?.phone ?? "No number saved yet"}
              </span>
            </span>
            <span className="settings-row-go" aria-hidden="true">
              &rsaquo;
            </span>
          </Link>

          {admin ? null : (
            <Link className="settings-row" href="/profile/banking">
              <span className="settings-row-text">
                <span className="settings-row-label">
                  {attendee ? "Payment account" : "Payout account"}
                </span>
                <span className="settings-row-value">
                  {savedBank
                    ? maskAccount(savedBank.bankName, savedBank.accountLast4)
                    : "Not saved yet"}
                </span>
              </span>
              <span className="settings-row-go" aria-hidden="true">
                &rsaquo;
              </span>
            </Link>
          )}

          {attendee ? (
            <Link className="settings-row" href="/profile/student">
              <span className="settings-row-text">
                <span className="settings-row-label">Student verification</span>
                <span className="settings-row-value">
                  {studentStatusLabel(studentStatus)}
                </span>
              </span>
              <span className="settings-row-go" aria-hidden="true">
                &rsaquo;
              </span>
            </Link>
          ) : null}

          <Link className="settings-row" href="/forgot-password">
            <span className="settings-row-text">
              <span className="settings-row-label">Password</span>
              <span className="settings-row-value">
                Reset with a code sent to your account email
              </span>
            </span>
            <span className="settings-row-go" aria-hidden="true">
              &rsaquo;
            </span>
          </Link>
        </div>
      </section>

      {attendee ? (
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
      ) : null}

      {organiser || admin ? (
        <section className="panel">
          <div className="panel-head">
            <h2>{admin ? "Events and accounts" : "Your events"}</h2>
            <Link
              className="btn btn-quiet btn-small"
              href={admin ? "/admin" : "/organiser"}
            >
              {admin ? "Admin" : "All events"}
            </Link>
          </div>
          <p className="hint">
            {admin
              ? "Every account, event and student card waiting for review is on the admin screens."
              : "Every event you own, with its seats allocated, sold and scanned, is on My events."}
          </p>
        </section>
      ) : null}
    </main>
  );
}
