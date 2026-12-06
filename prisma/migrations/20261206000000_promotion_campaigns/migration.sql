CREATE TABLE public.promotion_campaigns (
    campaign_id SERIAL PRIMARY KEY,
    name VARCHAR(160) NOT NULL CHECK (length(btrim(name)) > 0),
    kind VARCHAR(5) NOT NULL CHECK (kind IN ('sale', 'group')),
    policy JSONB NOT NULL CHECK (jsonb_typeof(policy) = 'object')
);
CREATE UNIQUE INDEX promotion_campaigns_campaign_id_kind_key ON public.promotion_campaigns(campaign_id, kind);

CREATE TABLE public.promotion_campaign_trips (
    trip_id INTEGER NOT NULL,
    kind VARCHAR(5) NOT NULL,
    campaign_id INTEGER NOT NULL,
    PRIMARY KEY (trip_id, kind),
    FOREIGN KEY (trip_id) REFERENCES public.trips(trip_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    FOREIGN KEY (campaign_id, kind) REFERENCES public.promotion_campaigns(campaign_id, kind) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX promotion_campaign_trips_campaign_id_kind_idx ON public.promotion_campaign_trips(campaign_id, kind);

CREATE TABLE public.invoice_promotion_campaigns (
    invoice_id INTEGER NOT NULL,
    campaign_id INTEGER NOT NULL,
    PRIMARY KEY (invoice_id, campaign_id),
    FOREIGN KEY (invoice_id) REFERENCES public.invoices(invoice_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    FOREIGN KEY (campaign_id) REFERENCES public.promotion_campaigns(campaign_id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX invoice_promotion_campaigns_campaign_id_invoice_id_idx ON public.invoice_promotion_campaigns(campaign_id, invoice_id);

ALTER TABLE public.promotion_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotion_campaign_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_promotion_campaigns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promotion_campaigns, public.promotion_campaign_trips, public.invoice_promotion_campaigns FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.promotion_campaigns_campaign_id_seq FROM PUBLIC;

DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON public.promotion_campaigns, public.promotion_campaign_trips, public.invoice_promotion_campaigns FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON SEQUENCE public.promotion_campaigns_campaign_id_seq FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
