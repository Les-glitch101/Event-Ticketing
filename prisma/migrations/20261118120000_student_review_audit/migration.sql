-- Student verification is account-level, so a confirmed student email must be
-- unique at the database level, not only checked in application code.
CREATE UNIQUE INDEX "users_studentEmail_key" ON "users"("studentEmail");

-- The rejection reason is shown on the attendee's profile, and the reviewer and
-- time give the decision an audit trail instead of only a status.
ALTER TABLE "users" ADD COLUMN "studentRejectionReason" TEXT;
ALTER TABLE "users" ADD COLUMN "studentReviewedById" TEXT REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "users" ADD COLUMN "studentReviewedAt" DATETIME;
CREATE INDEX "users_studentReviewedById_idx" ON "users"("studentReviewedById");
