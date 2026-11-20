-- Tickets keep what the seat actually cost, so a later price change cannot
-- rewrite a receipt. Existing tickets are backfilled from their type's price.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_tickets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eventId" TEXT NOT NULL,
    "ticketTypeId" TEXT NOT NULL,
    "attendeeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "pricePaidCents" INTEGER NOT NULL,
    "discountCodeId" TEXT,
    "paymentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'valid',
    "issuedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedInAt" DATETIME,
    "checkedInById" TEXT,
    CONSTRAINT "tickets_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "tickets_ticketTypeId_fkey" FOREIGN KEY ("ticketTypeId") REFERENCES "ticket_types" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "tickets_discountCodeId_fkey" FOREIGN KEY ("discountCodeId") REFERENCES "discount_codes" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "tickets_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "tickets_attendeeId_fkey" FOREIGN KEY ("attendeeId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "tickets_checkedInById_fkey" FOREIGN KEY ("checkedInById") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_tickets" ("attendeeId", "checkedInAt", "checkedInById", "code", "pricePaidCents", "discountCodeId", "paymentId", "eventId", "id", "issuedAt", "status", "ticketTypeId")
SELECT "attendeeId", "checkedInAt", "checkedInById", "code",
       (SELECT "priceCents" FROM "ticket_types" WHERE "ticket_types"."id" = "tickets"."ticketTypeId"),
       NULL,
       "paymentId",
       "eventId", "id", "issuedAt", "status", "ticketTypeId"
FROM "tickets";
DROP TABLE "tickets";
ALTER TABLE "new_tickets" RENAME TO "tickets";
CREATE UNIQUE INDEX "tickets_code_key" ON "tickets"("code");
CREATE INDEX "tickets_eventId_status_idx" ON "tickets"("eventId", "status");
CREATE INDEX "tickets_attendeeId_idx" ON "tickets"("attendeeId");
CREATE INDEX "tickets_discountCodeId_idx" ON "tickets"("discountCodeId");
CREATE INDEX "tickets_paymentId_idx" ON "tickets"("paymentId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
