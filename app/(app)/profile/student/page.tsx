import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { formatDate } from "@/lib/datetime";
import { maskEmail } from "@/lib/otp";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import {
  STUDENT_STATUS,
  STUDENT_STATUS_CLASS,
  studentEmailResendWaitSeconds,
  studentStatusLabel,
  type StudentVerificationStatus,
} from "@/lib/student-verification";

import { StudentEmailCodeForm, StudentVerificationForm } from "../profile-forms";

export const metadata: Metadata = {
  title: "Student verification | Event Ticketing",
};

export default async function StudentVerificationPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }
  // Student pricing belongs to attendees, which is the rule the submission
  // action enforces; the row is only listed for them on the profile.
  if (user.role !== "attendee") {
    redirect("/profile");
  }

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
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

  return (
    <main className="page">
      <p className="crumb">
        <Link href="/profile">&larr; Your profile</Link>
      </p>
      <h1>Student verification</h1>
      <p className="lede">
        Student-priced tickets need a student card photo and a confirmed student
        email, followed by an admin review.
      </p>

      <section className="panel">
        <div className="panel-head">
          <h2>Status</h2>
          <span className={STUDENT_STATUS_CLASS[studentStatus] ?? "tag"}>
            {studentStatusLabel(studentStatus)}
          </span>
        </div>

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
            Your student status is verified. Student tickets can be reserved at
            checkout.
          </p>
        ) : emailPending && account?.studentEmail ? (
          <StudentEmailCodeForm
            maskedEmail={maskEmail(account.studentEmail)}
            previewCode={previewCode}
            waitSeconds={waitSeconds}
          />
        ) : waitingForReview ? (
          <p className="notice">
            Your student email is confirmed and your card is waiting for an admin
            to approve it.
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
    </main>
  );
}
