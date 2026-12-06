BEGIN;

ALTER TABLE "vehicles" ADD COLUMN "image_url" TEXT;
ALTER TABLE "supply_items" ADD COLUMN "image_url" TEXT;

COMMIT;
