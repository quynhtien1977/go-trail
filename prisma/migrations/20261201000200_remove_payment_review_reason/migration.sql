BEGIN;

SET LOCAL lock_timeout = '5s';
LOCK TABLE public.payments IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.payments WHERE review_reason IS NOT NULL) THEN
    RAISE EXCEPTION 'payments.review_reason contains historical data; preserve it before removing the column';
  END IF;
END
$$;

ALTER TABLE public.payments DROP COLUMN review_reason;

COMMIT;
