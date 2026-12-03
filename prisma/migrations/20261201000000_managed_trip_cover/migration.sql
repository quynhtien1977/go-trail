BEGIN;
ALTER TABLE public.trip_media
  DROP CONSTRAINT trip_media_order_check,
  ADD CONSTRAINT trip_media_order_check CHECK (
    sort_order BETWEEN 0 AND 99 AND (placement <> 'Cover' OR sort_order IN (0, 1))
  );
COMMIT;
