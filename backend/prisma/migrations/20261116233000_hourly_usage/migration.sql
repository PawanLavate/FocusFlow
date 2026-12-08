CREATE TABLE "HourlyUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "hour" INTEGER NOT NULL,
    "seconds" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "HourlyUsage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HourlyUsage_userId_deviceId_websiteId_date_hour_key"
ON "HourlyUsage"("userId", "deviceId", "websiteId", "date", "hour");

CREATE INDEX "HourlyUsage_userId_date_idx"
ON "HourlyUsage"("userId", "date");

ALTER TABLE "HourlyUsage" ADD CONSTRAINT "HourlyUsage_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "HourlyUsage" ADD CONSTRAINT "HourlyUsage_deviceId_fkey"
FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "HourlyUsage" ADD CONSTRAINT "HourlyUsage_websiteId_fkey"
FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
