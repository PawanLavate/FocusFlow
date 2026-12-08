-- DropIndex
DROP INDEX "Device_userId_idx";

-- DropIndex
DROP INDEX "DailyUsage_userId_websiteId_date_key";

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "clientId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "WebsitePolicy" ADD COLUMN     "blockImmediately" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "DailyUsage" ADD COLUMN     "deviceId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "FocusSession" ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "deviceId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Device_userId_clientId_key" ON "Device"("userId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "DailyUsage_userId_deviceId_websiteId_date_key" ON "DailyUsage"("userId", "deviceId", "websiteId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "FocusSession_userId_deviceId_clientId_key" ON "FocusSession"("userId", "deviceId", "clientId");

-- AddForeignKey
ALTER TABLE "DailyUsage" ADD CONSTRAINT "DailyUsage_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FocusSession" ADD CONSTRAINT "FocusSession_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;
