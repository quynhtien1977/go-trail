BEGIN;

ALTER TABLE trips ADD COLUMN fare_policy jsonb;

-- Lift a policy when every non-demo Draft/Open departure of the route has it.
-- Keep the original rows for reference, including missing or conflicting policies.
WITH unanimous AS (
  SELECT trip_id, min(fare_policy::text)::jsonb AS policy
  FROM departures
  WHERE NOT is_demo AND status IN ('Draft', 'Open')
  GROUP BY trip_id
  HAVING count(*) = count(fare_policy) AND count(DISTINCT fare_policy) = 1
)
UPDATE trips AS t
SET fare_policy = u.policy
FROM unanimous AS u
WHERE t.trip_id = u.trip_id
  AND jsonb_typeof(u.policy->'tiers') = 'array'
  AND CASE
    WHEN u.policy->'sale' = 'null'::jsonb THEN true
    WHEN u.policy #>> '{sale,price}' ~ '^[1-9][0-9]{0,12}$'
      THEN (u.policy #>> '{sale,price}')::numeric < t.base_price
    ELSE false
  END;

COMMIT;
