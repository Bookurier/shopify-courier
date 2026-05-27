-- CreateTable
CREATE TABLE "ShopSettings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "bookurierEnabled" BOOLEAN NOT NULL DEFAULT true,
    "bookurierUsername" TEXT,
    "bookurierPassword" TEXT,
    "bookurierApiKey" TEXT,
    "bookurierPickupPoint" TEXT,
    "bookurierDefaultService" TEXT NOT NULL DEFAULT '9',
    "samedayEnabled" BOOLEAN NOT NULL DEFAULT false,
    "samedayEnvironment" TEXT NOT NULL DEFAULT 'prod',
    "samedayUsername" TEXT,
    "samedayPassword" TEXT,
    "samedayPickupPoint" TEXT,
    "samedayPackageType" TEXT NOT NULL DEFAULT '0',
    "autoAwbEnabled" BOOLEAN NOT NULL DEFAULT true,
    "autoAwbStatusNames" TEXT NOT NULL DEFAULT 'paid',
    "bookurierShippingNames" TEXT NOT NULL DEFAULT 'Bookurier',
    "samedayShippingNames" TEXT NOT NULL DEFAULT 'SameDay Locker,Sameday Locker,SameDay,Sameday',
    "lastPickupSyncAt" DATETIME,
    "lastPickupSyncCount" INTEGER NOT NULL DEFAULT 0,
    "lastPickupSyncError" TEXT,
    "lastLockerSyncAt" DATETIME,
    "lastLockerSyncCount" INTEGER NOT NULL DEFAULT 0,
    "lastLockerSyncError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SamedayLocker" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "lockerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "county" TEXT,
    "city" TEXT,
    "address" TEXT,
    "postalCode" TEXT,
    "latitude" REAL,
    "longitude" REAL,
    "boxesCount" INTEGER NOT NULL DEFAULT 0,
    "countryCode" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "rawPayload" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SamedayLocker_shop_fkey" FOREIGN KEY ("shop") REFERENCES "ShopSettings" ("shop") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SamedayLockerSelection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "cartToken" TEXT,
    "checkoutToken" TEXT,
    "orderId" TEXT,
    "orderName" TEXT,
    "lockerId" TEXT NOT NULL,
    "courier" TEXT NOT NULL DEFAULT 'sameday_locker',
    "source" TEXT NOT NULL DEFAULT 'cart_attribute',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SamedayLockerSelection_shop_fkey" FOREIGN KEY ("shop") REFERENCES "ShopSettings" ("shop") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SamedayLockerSelection_shop_lockerId_fkey" FOREIGN KEY ("shop", "lockerId") REFERENCES "SamedayLocker" ("shop", "lockerId") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CourierAwb" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderName" TEXT,
    "courier" TEXT NOT NULL,
    "awbCode" TEXT,
    "lockerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "panelStatus" TEXT NOT NULL DEFAULT 'pending',
    "panelStatusCheckedAt" DATETIME,
    "errorMessage" TEXT,
    "requestPayload" TEXT,
    "responsePayload" TEXT,
    "labelUrl" TEXT,
    "labelDownloadedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CourierAwb_shop_fkey" FOREIGN KEY ("shop") REFERENCES "ShopSettings" ("shop") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WebhookReceipt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "webhookId" TEXT,
    "resourceId" TEXT,
    "payloadHash" TEXT,
    "status" TEXT NOT NULL DEFAULT 'processed',
    "errorMessage" TEXT,
    "processedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "ShopSettings_shop_key" ON "ShopSettings"("shop");

-- CreateIndex
CREATE INDEX "SamedayLocker_shop_city_idx" ON "SamedayLocker"("shop", "city");

-- CreateIndex
CREATE INDEX "SamedayLocker_shop_county_idx" ON "SamedayLocker"("shop", "county");

-- CreateIndex
CREATE INDEX "SamedayLocker_shop_isActive_idx" ON "SamedayLocker"("shop", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "SamedayLocker_shop_lockerId_key" ON "SamedayLocker"("shop", "lockerId");

-- CreateIndex
CREATE INDEX "SamedayLockerSelection_shop_cartToken_idx" ON "SamedayLockerSelection"("shop", "cartToken");

-- CreateIndex
CREATE INDEX "SamedayLockerSelection_shop_checkoutToken_idx" ON "SamedayLockerSelection"("shop", "checkoutToken");

-- CreateIndex
CREATE INDEX "SamedayLockerSelection_shop_orderId_idx" ON "SamedayLockerSelection"("shop", "orderId");

-- CreateIndex
CREATE INDEX "CourierAwb_shop_courier_idx" ON "CourierAwb"("shop", "courier");

-- CreateIndex
CREATE INDEX "CourierAwb_shop_status_idx" ON "CourierAwb"("shop", "status");

-- CreateIndex
CREATE INDEX "CourierAwb_shop_panelStatus_idx" ON "CourierAwb"("shop", "panelStatus");

-- CreateIndex
CREATE UNIQUE INDEX "CourierAwb_shop_orderId_key" ON "CourierAwb"("shop", "orderId");

-- CreateIndex
CREATE INDEX "WebhookReceipt_shop_topic_idx" ON "WebhookReceipt"("shop", "topic");

-- CreateIndex
CREATE INDEX "WebhookReceipt_shop_resourceId_idx" ON "WebhookReceipt"("shop", "resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookReceipt_shop_topic_webhookId_key" ON "WebhookReceipt"("shop", "topic", "webhookId");
