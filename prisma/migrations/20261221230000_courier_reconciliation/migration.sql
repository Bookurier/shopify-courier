ALTER TABLE "CourierAwb" ADD COLUMN "claimToken" TEXT;
ALTER TABLE "CourierAwb" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CourierAwb" ADD COLUMN "manualRetryRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CourierAwbAttempt" ADD COLUMN "resolvedBy" TEXT;
ALTER TABLE "CourierAwbAttempt" ADD COLUMN "resolvedAt" DATETIME;
