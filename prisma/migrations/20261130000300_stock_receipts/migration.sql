CREATE TYPE "StockReceiptStatus" AS ENUM ('Draft', 'Pending', 'Returned', 'Posted');

CREATE TABLE stock_receipts (
  receipt_id serial PRIMARY KEY,
  status "StockReceiptStatus" NOT NULL DEFAULT 'Draft',
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  idempotency_key text NOT NULL,
  supplier_name text NOT NULL,
  supplier_tax_id text,
  supplier_key text NOT NULL,
  invoice_number text NOT NULL,
  invoice_key text NOT NULL,
  invoice_date date NOT NULL,
  adjustment numeric(14, 0) NOT NULL,
  invoice_total numeric(14, 0) NOT NULL CHECK (invoice_total >= 0),
  note text,
  author_id integer NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  reviewer_id integer REFERENCES users(user_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  review_note text,
  created_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  posted_at timestamptz(6),
  CONSTRAINT stock_receipts_review_state CHECK (
    (status IN ('Draft', 'Pending') AND reviewer_id IS NULL AND review_note IS NULL AND posted_at IS NULL)
    OR (status = 'Returned' AND reviewer_id IS NOT NULL AND reviewer_id <> author_id AND review_note IS NOT NULL AND posted_at IS NULL)
    OR (status = 'Posted' AND reviewer_id IS NOT NULL AND reviewer_id <> author_id AND review_note IS NULL AND posted_at IS NOT NULL)
  )
);
CREATE UNIQUE INDEX stock_receipts_idempotency_key_key ON stock_receipts(idempotency_key);
CREATE UNIQUE INDEX stock_receipts_supplier_key_invoice_key_key ON stock_receipts(supplier_key, invoice_key);
CREATE INDEX stock_receipts_author_id_receipt_id_idx ON stock_receipts(author_id, receipt_id);
CREATE INDEX stock_receipts_status_receipt_id_idx ON stock_receipts(status, receipt_id);

CREATE TABLE stock_receipt_lines (
  line_id serial PRIMARY KEY,
  receipt_id integer NOT NULL REFERENCES stock_receipts(receipt_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  item_id integer NOT NULL REFERENCES supply_items(item_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  item_name text NOT NULL,
  unit text NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 1000000),
  unit_cost numeric(14, 0) NOT NULL CHECK (unit_cost >= 0 AND unit_cost * quantity <= 99999999999999)
);
CREATE UNIQUE INDEX stock_receipt_lines_receipt_id_item_id_key ON stock_receipt_lines(receipt_id, item_id);
CREATE INDEX stock_receipt_lines_item_id_idx ON stock_receipt_lines(item_id);

ALTER TABLE supply_transactions ADD COLUMN receipt_line_id integer
  REFERENCES stock_receipt_lines(line_id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE supply_transactions ADD CONSTRAINT supply_transactions_receipt_line_check
  CHECK (receipt_line_id IS NULL OR (txn_type = 'Receive' AND unit_cost IS NOT NULL));
CREATE UNIQUE INDEX supply_transactions_receipt_line_id_key ON supply_transactions(receipt_line_id);

ALTER TABLE stock_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_receipt_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON stock_receipts, stock_receipt_lines FROM PUBLIC;
REVOKE ALL ON SEQUENCE stock_receipts_receipt_id_seq, stock_receipt_lines_line_id_seq FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON stock_receipts, stock_receipt_lines FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON SEQUENCE stock_receipts_receipt_id_seq, stock_receipt_lines_line_id_seq FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
