-- Student tickets are marked explicitly on the ticket type, and the attendee
-- carries the submitted number and its review state.
ALTER TABLE "users" ADD COLUMN "studentNumber" TEXT;
ALTER TABLE "users" ADD COLUMN "studentVerificationStatus" TEXT NOT NULL DEFAULT 'unverified';
ALTER TABLE "users" ADD COLUMN "studentSubmittedAt" DATETIME;
ALTER TABLE "users" ADD COLUMN "studentVerifiedAt" DATETIME;

ALTER TABLE "ticket_types" ADD COLUMN "requiresStudentVerification" BOOLEAN NOT NULL DEFAULT false;

-- Existing student-priced types keep working as student types after the
-- migration; new types get the flag from the organiser form.
UPDATE "ticket_types"
SET "requiresStudentVerification" = true
WHERE lower("name") = 'student';
