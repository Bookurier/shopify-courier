ALTER TABLE "ShopSettings" ADD COLUMN "dpdEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ShopSettings" ADD COLUMN "dpdUsername" TEXT;
ALTER TABLE "ShopSettings" ADD COLUMN "dpdPassword" TEXT;
