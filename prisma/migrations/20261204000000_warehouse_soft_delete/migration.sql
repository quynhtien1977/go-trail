BEGIN;

ALTER TABLE "supply_items"
    ADD COLUMN "deleted_at" TIMESTAMPTZ(6),
    ADD CONSTRAINT "supply_items_deleted_at_requires_inactive_check"
        CHECK ("deleted_at" IS NULL OR NOT "is_active");

ALTER TABLE "suppliers"
    ADD COLUMN "deleted_at" TIMESTAMPTZ(6),
    ADD CONSTRAINT "suppliers_deleted_at_requires_inactive_check"
        CHECK ("deleted_at" IS NULL OR NOT "is_active");

ALTER TABLE "stock_receipts"
    ADD COLUMN "deleted_at" TIMESTAMPTZ(6),
    ADD CONSTRAINT "stock_receipts_deleted_at_requires_draft_check"
        CHECK ("deleted_at" IS NULL OR ("status" = 'Draft' AND "invoice_key" IS NULL));

COMMIT;
