ALTER TABLE "CourierAwb" ADD COLUMN "creationState" TEXT NOT NULL DEFAULT 'idle';
UPDATE "CourierAwb" SET "creationState" = 'created' WHERE "awbCode" IS NOT NULL;
-- Historical requests without a saved AWB cannot safely be retried automatically.
UPDATE "CourierAwb" SET "creationState" = 'uncertain', "panelStatus" = 'error', "errorMessage" = 'Previous AWB request requires verification before retry.' WHERE "awbCode" IS NULL AND "requestPayload" IS NOT NULL;
CREATE TABLE "CourierAwbAttempt" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "shop" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "courier" TEXT NOT NULL,
  "trigger" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'pending',
  "requestPayload" TEXT,
  "responsePayload" TEXT,
  "awbCode" TEXT,
  "errorMessage" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "CourierAwbAttempt_shop_orderId_fkey" FOREIGN KEY ("shop", "orderId") REFERENCES "CourierAwb" ("shop", "orderId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CourierAwbAttempt_shop_orderId_createdAt_idx" ON "CourierAwbAttempt"("shop", "orderId", "createdAt");
