BEGIN;
ALTER TABLE payments ADD COLUMN voucher_unavailable boolean NOT NULL DEFAULT FALSE;
ALTER TABLE payments ADD CONSTRAINT payments_voucher_unavailable_needs_review
  CHECK (NOT voucher_unavailable OR (status = 'NeedsReview' AND invoice_id IS NOT NULL));
COMMIT;
