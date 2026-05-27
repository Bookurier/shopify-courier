-- AlterTable
ALTER TABLE "CourierAwb" ADD COLUMN "orderPayload" TEXT;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ShopSettings" (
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
    "samedayServicesCache" TEXT NOT NULL DEFAULT '{}',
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
INSERT INTO "new_ShopSettings" ("autoAwbEnabled", "autoAwbStatusNames", "bookurierApiKey", "bookurierDefaultService", "bookurierEnabled", "bookurierPassword", "bookurierPickupPoint", "bookurierShippingNames", "bookurierUsername", "createdAt", "id", "lastLockerSyncAt", "lastLockerSyncCount", "lastLockerSyncError", "lastPickupSyncAt", "lastPickupSyncCount", "lastPickupSyncError", "samedayEnabled", "samedayEnvironment", "samedayPackageType", "samedayPassword", "samedayPickupPoint", "samedayShippingNames", "samedayUsername", "shop", "updatedAt") SELECT "autoAwbEnabled", "autoAwbStatusNames", "bookurierApiKey", "bookurierDefaultService", "bookurierEnabled", "bookurierPassword", "bookurierPickupPoint", "bookurierShippingNames", "bookurierUsername", "createdAt", "id", "lastLockerSyncAt", "lastLockerSyncCount", "lastLockerSyncError", "lastPickupSyncAt", "lastPickupSyncCount", "lastPickupSyncError", "samedayEnabled", "samedayEnvironment", "samedayPackageType", "samedayPassword", "samedayPickupPoint", "samedayShippingNames", "samedayUsername", "shop", "updatedAt" FROM "ShopSettings";
DROP TABLE "ShopSettings";
ALTER TABLE "new_ShopSettings" RENAME TO "ShopSettings";
CREATE UNIQUE INDEX "ShopSettings_shop_key" ON "ShopSettings"("shop");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
