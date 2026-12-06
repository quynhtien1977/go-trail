BEGIN;
ALTER TABLE public.promotion_campaign_trips
  DROP CONSTRAINT promotion_campaign_trips_campaign_id_kind_fkey,
  DROP CONSTRAINT promotion_campaign_trips_pkey;
DROP INDEX public.promotion_campaign_trips_campaign_id_kind_idx;
ALTER TABLE public.promotion_campaign_trips
  DROP COLUMN kind,
  ADD PRIMARY KEY (trip_id, campaign_id),
  ADD FOREIGN KEY (campaign_id) REFERENCES public.promotion_campaigns(campaign_id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX promotion_campaign_trips_campaign_id_idx ON public.promotion_campaign_trips(campaign_id);
COMMIT;
