-- A password reset must end sessions that were signed in before it. Existing
-- accounts start at zero, which matches the version on cookies already issued.
ALTER TABLE "users" ADD COLUMN "sessionEpoch" INTEGER NOT NULL DEFAULT 0;

-- A cell number is only changed after a code sent to the account email is
-- confirmed, so the pending number and its code live together.
CREATE TABLE "phone_changes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "previewCode" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "phone_changes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "phone_changes_userId_key" ON "phone_changes"("userId");
