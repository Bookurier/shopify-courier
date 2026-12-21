ALTER TABLE "ShopSettings" ADD COLUMN "dragonEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ShopSettings" ADD COLUMN "dragonApiKey" TEXT;
ALTER TABLE "ShopSettings" ADD COLUMN "dragonBranchId" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ShopSettings" ADD COLUMN "dragonCodPaymentType" TEXT NOT NULL DEFAULT 'cash';
