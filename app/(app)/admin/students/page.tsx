import type { Metadata } from "next";
import Link from "next/link";

import { requireAdmin } from "@/lib/access";
import { reviewStudentVerificationAction } from "@/lib/actions/students";
import { formatWhen } from "@/lib/datetime";
import {
  countPendingStudentVerifications,
  listPendingStudentVerifications,
  STUDENT_QUEUE_PAGE_SIZE,
} from "@/lib/student-verification";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Student approvals | Event Ticketing",
};

type PageProps = {
  searchParams: Promise<{
    problem?: string;
    reviewed?: string;
    page?: string;
  }>;
};

export default async function StudentApprovalsPage({
  searchParams,
}: PageProps) {
  const admin = await requireAdmin();
  const { problem, reviewed, page: pageParam } = await searchParams;
  const requestedPage = Math.max(
    0,
    Number.parseInt(pageParam ?? "1", 10) - 1 || 0,
  );
  const total = await countPendingStudentVerifications(admin);
  const totalPages = Math.max(1, Math.ceil(total / STUDENT_QUEUE_PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages - 1);
  const pending = await listPendingStudentVerifications(admin, page);

  return (
    <main className="page">
      <p className="crumb">
        <Link href="/admin">&larr; Admin</Link>
      </p>

      <div className="panel-head">
        <div>
          <p className="eyebrow">Student verification</p>
          <h1>Student approvals</h1>
          <p className="lede">
            Check the student card photo and the confirmed student email before
            a Student ticket can be reserved. Approval is account-level and is
            done by an admin, because student verification is not tied to one
            organiser's event.
          </p>
        </div>
        <span className="tag">
          {total} waiting
        </span>
      </div>

      {reviewed === "approved" ? (
        <p className="notice" role="status">
          Student verification approved. The attendee can now reserve Student tickets.
        </p>
      ) : null}

      {reviewed === "rejected" ? (
        <p className="form-error" role="alert">
          Student verification rejected. The attendee can submit a new card
          photo and student email in Profile.
        </p>
      ) : null}

      {problem ? (
        <p className="form-error" role="alert">
          {problem}
        </p>
      ) : null}

      <section className="panel">
        {pending.length === 0 ? (
          <p>
            No student verifications are waiting for review. A submission
            appears here after the attendee confirms their student email on
            their Profile page.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Attendee</th>
                  <th scope="col">Account email</th>
                  <th scope="col">Student email</th>
                  <th scope="col">Student card</th>
                  <th scope="col">Submitted</th>
                  <th scope="col">Review</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((account) => (
                  <tr key={account.id}>
                    <th scope="row">{account.name}</th>
                    <td>{account.email}</td>
                    <td>
                      <code>{account.studentEmail}</code>
                      <div className="hint">Email confirmed</div>
                    </td>
                    <td>
                      {account.studentCardImage ? (
                        <a
                          href={account.studentCardImage}
                          target="_blank"
                          rel="noreferrer"
                          title={`Open the student card for ${account.name}`}
                        >
                          <img
                            className="student-card-photo"
                            src={account.studentCardImage}
                            alt={`Student card for ${account.name}`}
                            loading="lazy"
                          />
                        </a>
                      ) : (
                        "No photo"
                      )}
                    </td>
                    <td>
                      {account.studentSubmittedAt
                        ? formatWhen(account.studentSubmittedAt)
                        : "Not recorded"}
                    </td>
                    <td>
                      <div className="table-form">
                        <form action={reviewStudentVerificationAction}>
                          <input
                            type="hidden"
                            name="attendeeId"
                            value={account.id}
                          />
                          <input
                            type="hidden"
                            name="decision"
                            value="approved"
                          />
                          <button className="btn btn-small" type="submit">
                            Approve
                          </button>
                        </form>
                        <form action={reviewStudentVerificationAction}>
                          <input
                            type="hidden"
                            name="attendeeId"
                            value={account.id}
                          />
                          <input
                            type="hidden"
                            name="decision"
                            value="rejected"
                          />
                          <label
                            className="hint"
                            htmlFor={`reason-${account.id}`}
                          >
                            Reason shown to the attendee
                          </label>
                          <input
                            id={`reason-${account.id}`}
                            name="reason"
                            type="text"
                            maxLength={500}
                            placeholder="For example: name does not match"
                            required
                          />
                          <button
                            className="btn btn-quiet btn-small"
                            type="submit"
                          >
                            Reject
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 ? (
          <nav className="pager" aria-label="Student approval pages">
            {page > 0 ? (
              <Link href={`/admin/students?page=${page}`}>Newer</Link>
            ) : (
              <span />
            )}
            <span>
              Page {page + 1} of {totalPages}
            </span>
            {page + 1 < totalPages ? (
              <Link href={`/admin/students?page=${page + 2}`}>Older</Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>
    </main>
  );
}
