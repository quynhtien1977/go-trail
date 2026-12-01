ALTER TABLE departure_costs
  ADD COLUMN staff_id integer REFERENCES staff(staff_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN idempotency_key text,
  ADD COLUMN created_at timestamptz(6),
  ADD CONSTRAINT departure_costs_staff_type_check CHECK (staff_id IS NULL OR cost_type = 'Staff');

ALTER TABLE departure_costs ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX departure_costs_idempotency_key_key ON departure_costs(idempotency_key);

ALTER TABLE supply_transactions
  ADD COLUMN unit_cost numeric(14, 0),
  ADD CONSTRAINT supply_transactions_receive_unit_cost_check CHECK (
    unit_cost IS NULL OR (txn_type = 'Receive' AND unit_cost >= 0 AND unit_cost * quantity <= 99999999999999)
  );
