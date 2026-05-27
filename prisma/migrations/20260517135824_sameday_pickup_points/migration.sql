-- CreateTable
CREATE TABLE "SamedayPickupPoint" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "pickupPointId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "county" TEXT,
    "city" TEXT,
    "address" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "rawPayload" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SamedayPickupPoint_shop_fkey" FOREIGN KEY ("shop") REFERENCES "ShopSettings" ("shop") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "SamedayPickupPoint_shop_city_idx" ON "SamedayPickupPoint"("shop", "city");

-- CreateIndex
CREATE INDEX "SamedayPickupPoint_shop_isActive_idx" ON "SamedayPickupPoint"("shop", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "SamedayPickupPoint_shop_pickupPointId_key" ON "SamedayPickupPoint"("shop", "pickupPointId");
