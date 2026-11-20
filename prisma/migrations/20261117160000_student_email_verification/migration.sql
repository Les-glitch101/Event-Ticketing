-- Student verification now uses a student card photo and a student email that
-- receives a one-time code. The old numbers cannot prove a student email, so
-- every account starts again as unverified.
PRAGMA foreign_keys=OFF;
PRAGMA defer_foreign_keys=ON;

CREATE TABLE "new_users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "emailVerifiedAt" DATETIME,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'attendee',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "studentEmail" TEXT,
    "studentCardImage" TEXT,
    "studentVerificationStatus" TEXT NOT NULL DEFAULT 'unverified',
    "studentSubmittedAt" DATETIME,
    "studentEmailVerifiedAt" DATETIME,
    "studentVerifiedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_users" (
    "id", "name", "email", "phone", "emailVerifiedAt", "passwordHash",
    "role", "isActive", "studentEmail", "studentCardImage",
    "studentVerificationStatus", "studentSubmittedAt", "studentEmailVerifiedAt",
    "studentVerifiedAt", "createdAt"
)
SELECT
    "id", "name", "email", "phone", "emailVerifiedAt", "passwordHash",
    "role", "isActive", NULL, NULL,
    'unverified', NULL, NULL, NULL, "createdAt"
FROM "users";

DROP TABLE "users";
ALTER TABLE "new_users" RENAME TO "users";
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

CREATE TABLE "student_email_verifications" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "previewCode" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "student_email_verifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "student_email_verifications_userId_key" ON "student_email_verifications"("userId");

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
