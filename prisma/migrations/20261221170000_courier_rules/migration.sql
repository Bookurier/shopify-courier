ALTER TABLE "ShopSettings" ADD COLUMN "defaultCouriers" TEXT NOT NULL DEFAULT '["bookurier"]';
ALTER TABLE "ShopSettings" ADD COLUMN "courierRules" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "CourierAwb" ADD COLUMN "courierPlan" TEXT;
