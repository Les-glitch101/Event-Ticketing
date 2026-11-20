-- A card photo is evidence for one review, not a record to keep. Rows decided
-- before this policy was written keep their reason, reviewer and time; the
-- image goes, so no approved or rejected card is left in the database.
UPDATE "users"
SET "studentCardImage" = NULL
WHERE "studentVerificationStatus" IN ('verified', 'rejected');
