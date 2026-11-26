-- AlterTable
ALTER TABLE "check_ins" ADD COLUMN "clientScanId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "check_ins_clientScanId_key" ON "check_ins"("clientScanId");
