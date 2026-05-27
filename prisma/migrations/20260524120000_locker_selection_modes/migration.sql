ALTER TABLE "ShopSettings" ADD COLUMN "lockerSelectionMode" TEXT NOT NULL DEFAULT 'manual_admin';
ALTER TABLE "ShopSettings" ADD COLUMN "cartLockerWidgetEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ShopSettings" ADD COLUMN "checkoutLockerStatus" TEXT NOT NULL DEFAULT 'not_configured';
