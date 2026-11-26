-- The street address is required now that the form has a lookup for it. Rows
-- written while the column was optional have nothing in it, so they take the
-- venue name: it is what the attendee already sees on the listing, and an
-- address that repeats the venue is better than dropping the row or leaving a
-- blank where the door should be. Blank strings are filled too, because the app
-- refuses anything shorter than 3 characters.
UPDATE "events"
SET "location" = "venue"
WHERE "location" IS NULL OR trim("location") = '';

-- RedefineTables: SQLite cannot add a NOT NULL constraint to an existing
-- column, so the table is rebuilt with the same shape and the rows copied
-- across. Every column is listed explicitly, so a row that somehow still has a
-- null address fails the copy instead of being lost silently.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organiserId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "venue" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "description" TEXT,
    "startsAt" DATETIME NOT NULL,
    "endsAt" DATETIME NOT NULL,
    "capacity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "events_organiserId_fkey" FOREIGN KEY ("organiserId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_events" ("capacity", "createdAt", "description", "endsAt", "id", "location", "organiserId", "startsAt", "status", "title", "venue") SELECT "capacity", "createdAt", "description", "endsAt", "id", "location", "organiserId", "startsAt", "status", "title", "venue" FROM "events";
DROP TABLE "events";
ALTER TABLE "new_events" RENAME TO "events";
CREATE INDEX "events_organiserId_idx" ON "events"("organiserId");
CREATE INDEX "events_status_startsAt_idx" ON "events"("status", "startsAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
