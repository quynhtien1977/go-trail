-- A supply has one current unit price; existing receipt prices remain historical.
ALTER TABLE supply_items ADD COLUMN unit_price numeric(14, 0);
ALTER TABLE supply_items ADD CONSTRAINT supply_items_unit_price_nonnegative
  CHECK (unit_price IS NULL OR unit_price >= 0);

-- Supplier invoice details are optional for internally approved simulated purchases.
-- Existing supplier and invoice data are retained.
ALTER TABLE stock_receipts
  ALTER COLUMN supplier_name DROP NOT NULL,
  ALTER COLUMN supplier_key DROP NOT NULL,
  ALTER COLUMN invoice_number DROP NOT NULL,
  ALTER COLUMN invoice_key DROP NOT NULL,
  ALTER COLUMN invoice_date DROP NOT NULL;

-- Old approved receipts retain their existing, unknown payment status.
ALTER TABLE stock_receipts ADD COLUMN simulated_paid_at timestamptz(6);
ALTER TABLE stock_receipts ADD CONSTRAINT stock_receipts_simulated_payment_check
  CHECK (simulated_paid_at IS NULL OR (status = 'Posted' AND posted_at = simulated_paid_at));

CREATE TABLE suppliers (
  supplier_id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  website_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE stock_receipts ADD COLUMN supplier_id integer REFERENCES suppliers(supplier_id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX stock_receipts_supplier_id_receipt_id_idx ON stock_receipts(supplier_id, receipt_id);
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON suppliers FROM PUBLIC;
REVOKE ALL ON SEQUENCE suppliers_supplier_id_seq FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON suppliers FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON SEQUENCE suppliers_supplier_id_seq FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
