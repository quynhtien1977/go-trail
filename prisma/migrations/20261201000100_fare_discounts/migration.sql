BEGIN;
ALTER TABLE departures ADD COLUMN fare_policy jsonb;

CREATE TABLE vouchers (
  voucher_id serial PRIMARY KEY,
  code varchar(24) NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]{3,24}$'),
  kind varchar(7) NOT NULL CHECK (kind IN ('percent', 'fixed')),
  value decimal(13,0) NOT NULL CHECK (value > 0 AND (kind <> 'percent' OR value < 100)),
  minimum decimal(13,0) NOT NULL CHECK (minimum >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  usage_limit integer NOT NULL CHECK (usage_limit BETWEEN 1 AND 999999),
  paused boolean NOT NULL DEFAULT false,
  CHECK (starts_at IS NULL OR ends_at IS NULL OR starts_at < ends_at)
);

CREATE TABLE voucher_trips (
  voucher_id integer NOT NULL REFERENCES vouchers(voucher_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  trip_id integer NOT NULL REFERENCES trips(trip_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  PRIMARY KEY (voucher_id, trip_id)
);
CREATE INDEX voucher_trips_trip_id_idx ON voucher_trips (trip_id);

ALTER TABLE invoices ADD COLUMN fare_breakdown jsonb,
  ADD COLUMN quote_key char(64) CHECK (quote_key ~ '^[a-f0-9]{64}$'),
  ADD COLUMN voucher_id integer REFERENCES vouchers(voucher_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT invoices_fare_total_check CHECK (
    fare_breakdown IS NULL OR (
      fare_breakdown->>'total_amount' IS NOT NULL AND fare_breakdown->>'total_amount' = total_amount::text
    )
  ),
  ADD CONSTRAINT invoices_voucher_snapshot_check CHECK (voucher_id IS NULL OR (fare_breakdown->>'voucher_code') IS NOT NULL);
CREATE INDEX invoices_voucher_id_status_expires_at_idx ON invoices (voucher_id, status, expires_at);
ALTER TABLE payments ADD COLUMN review_reason text CHECK (review_reason = 'voucher_unavailable');

ALTER TABLE vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE voucher_trips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vouchers, voucher_trips FROM PUBLIC;
REVOKE ALL ON SEQUENCE vouchers_voucher_id_seq FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON vouchers, voucher_trips FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON SEQUENCE vouchers_voucher_id_seq FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
COMMIT;
