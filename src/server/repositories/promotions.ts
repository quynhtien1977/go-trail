import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { PromotionOrigin, PromotionQuery, PromotionStatus } from "@/schemas/promotions";
import type { DataClient, Transaction } from "./database";
import type { FarePolicy } from "@/schemas/fare";
import { campaignStorageAvailable } from "./promotion-campaigns";

const tripPromotionSelect = { trip_id: true, name: true, is_active: true, base_price: true, fare_policy: true } satisfies Prisma.TripSelect;

export function readTripPromotion(tx: DataClient, tripId: number) {
  return tx.trip.findUnique({ where: { trip_id: tripId }, select: tripPromotionSelect });
}

export async function lockTripPromotion(tx: Transaction, tripId: number) {
  await tx.$queryRaw`SELECT trip_id FROM trips WHERE trip_id = ${tripId} FOR UPDATE`;
  return readTripPromotion(tx, tripId);
}

export function lockTripPromotions(tx: Transaction, ids: number[]) {
  return tx.$queryRaw<{ trip_id: number; name: string; is_active: boolean; base_price: Prisma.Decimal; fare_policy: unknown }[]>`
    SELECT trip_id, name, is_active, base_price, fare_policy FROM trips
    WHERE trip_id IN (${Prisma.join(ids)}) ORDER BY trip_id FOR UPDATE
  `;
}

export function writeTripPromotion(tx: Transaction, tripId: number, basePrice: string, policy: FarePolicy | null) {
  return tx.trip.update({ where: { trip_id: tripId },
    data: { base_price: basePrice, fare_policy: policy ?? Prisma.DbNull }, select: tripPromotionSelect });
}

type Source = {
  id: number;
  source: PromotionOrigin;
  name: string;
  status: PromotionStatus;
  editable: boolean;
  starts_at: string | null;
  ends_at: string | null;
  scope: string;
} & (
  | { type: "sale"; data: { regular: string | null; price: string | null; percent: number | null } }
  | { type: "group"; data: { min_seats: number; percent: number } }
  | { type: "voucher"; data: { value: string; kind: string; paid: number; held: number; limit: number } }
);

// Counting the complete union also gives an accurate total for an out-of-range page.
export async function readPromotionPage(tx: DataClient, query: PromotionQuery, at: Date) {
  const skip = (query.page - 1) * query.pageSize;
  const timestamp = at.toISOString();
  const campaignsAvailable = await campaignStorageAvailable(tx);
  return tx.$queryRaw<((Source | { id: null }) & { total: number })[]>(Prisma.sql`
    WITH route_offers AS (
      SELECT t.trip_id AS id, offer.type, 'trip' AS source, t.name, t.name AS scope, t.name AS search_scope,
        t.is_active AS editable, offer.starts_at, offer.ends_at, offer.data,
        CASE WHEN NOT t.is_active THEN 'unavailable'
             WHEN offer.ends_at <= ${timestamp}::timestamptz THEN 'expired'
             WHEN offer.type = 'sale' AND (offer.data->>'price')::numeric >= t.base_price THEN 'unavailable'
             WHEN offer.starts_at > ${timestamp}::timestamptz THEN 'upcoming'
             ELSE 'active' END AS status
      FROM trips t
      CROSS JOIN LATERAL (
        SELECT 'sale' AS type, (t.fare_policy #>> '{sale,starts_at}')::timestamptz AS starts_at,
          (t.fare_policy #>> '{sale,ends_at}')::timestamptz AS ends_at,
          jsonb_build_object('regular', t.base_price::text,
            'price', coalesce(t.fare_policy #>> '{sale,price}',
              (t.base_price - trunc(t.base_price * (t.fare_policy #>> '{sale,percent}')::numeric / 100))::text),
            'percent', t.fare_policy #> '{sale,percent}') AS data
        WHERE t.fare_policy #>> '{sale,price}' IS NOT NULL OR t.fare_policy #>> '{sale,percent}' IS NOT NULL
        UNION ALL
        SELECT 'group', (t.fare_policy #>> '{tier_window,starts_at}')::timestamptz,
          (t.fare_policy #>> '{tier_window,ends_at}')::timestamptz, t.fare_policy #> '{tiers,0}'
        WHERE t.fare_policy #>> '{tiers,0,min_seats}' IS NOT NULL
      ) offer
      ${campaignsAvailable ? Prisma.sql`WHERE NOT EXISTS (
        SELECT FROM promotion_campaign_trips ct JOIN promotion_campaigns cp USING (campaign_id)
        WHERE ct.trip_id = t.trip_id AND cp.kind = offer.type
      )` : Prisma.empty}
    ), ${campaignsAvailable ? Prisma.sql`campaign_offers AS (
      SELECT p.campaign_id AS id, p.kind AS type, 'campaign' AS source, p.name,
        (s.trip_count::text || ' tuyến') AS scope, s.names AS search_scope, true AS editable,
        timing.starts_at, timing.ends_at,
        CASE WHEN p.kind = 'sale' THEN p.policy->'sale' ELSE p.policy #> '{tiers,0}' END AS data,
        CASE WHEN NOT coalesce(s.available, false) THEN 'unavailable'
             WHEN timing.ends_at <= ${timestamp}::timestamptz THEN 'expired'
             WHEN timing.starts_at > ${timestamp}::timestamptz THEN 'upcoming'
             ELSE 'active' END AS status
      FROM promotion_campaigns p
      CROSS JOIN LATERAL (
        SELECT count(*) AS trip_count, string_agg(t.name, ', ' ORDER BY t.name, t.trip_id) AS names,
          bool_or(t.is_active AND (p.kind = 'group' OR coalesce(
            (p.policy #>> '{sale,price}')::numeric < t.base_price,
            trunc(t.base_price * (p.policy #>> '{sale,percent}')::numeric / 100) > 0
          ))) AS available
        FROM promotion_campaign_trips ct JOIN trips t USING (trip_id) WHERE ct.campaign_id = p.campaign_id
      ) s
      CROSS JOIN LATERAL (
        SELECT (p.policy #>> ARRAY[CASE p.kind WHEN 'sale' THEN 'sale' ELSE 'tier_window' END, 'starts_at'])::timestamptz AS starts_at,
          (p.policy #>> ARRAY[CASE p.kind WHEN 'sale' THEN 'sale' ELSE 'tier_window' END, 'ends_at'])::timestamptz AS ends_at
      ) timing
    ),` : Prisma.empty} voucher_uses AS (
      SELECT voucher_id, count(*) FILTER (WHERE status = 'Paid') AS paid,
        count(*) FILTER (WHERE status = 'Pending') AS held
      FROM invoices
      WHERE voucher_id IS NOT NULL AND (status = 'Paid' OR (status = 'Pending' AND expires_at > ${timestamp}::timestamptz))
      GROUP BY voucher_id
    ), voucher_scopes AS (
      SELECT vt.voucher_id, string_agg(t.name, ', ' ORDER BY t.name, t.trip_id) AS names
      FROM voucher_trips vt JOIN trips t USING (trip_id) GROUP BY vt.voucher_id
    ), offers AS (
      SELECT * FROM route_offers
      ${campaignsAvailable ? Prisma.sql`UNION ALL SELECT * FROM campaign_offers` : Prisma.empty}
      UNION ALL
      SELECT v.voucher_id, 'voucher', 'voucher', v.code, coalesce(s.names, 'Tất cả tuyến'), s.names, true,
        v.starts_at, v.ends_at, jsonb_build_object('kind', v.kind, 'value', v.value::text,
          'paid', coalesce(u.paid, 0), 'held', coalesce(u.held, 0), 'limit', v.usage_limit),
        CASE WHEN v.paused THEN 'paused' WHEN v.ends_at <= ${timestamp}::timestamptz THEN 'expired'
             WHEN v.starts_at > ${timestamp}::timestamptz THEN 'upcoming'
             WHEN coalesce(u.paid, 0) + coalesce(u.held, 0) >= v.usage_limit THEN 'exhausted'
             ELSE 'active' END
      FROM vouchers v LEFT JOIN voucher_uses u USING (voucher_id) LEFT JOIN voucher_scopes s USING (voucher_id)
    ), filtered AS (
      SELECT * FROM offers WHERE true
        ${query.type ? Prisma.sql`AND type = ${query.type}` : Prisma.empty}
        ${query.status ? Prisma.sql`AND status = ${query.status}` : Prisma.empty}
        ${query.q ? Prisma.sql`AND (strpos(lower(name), lower(${query.q})) > 0 OR strpos(lower(scope), lower(${query.q})) > 0 OR strpos(lower(search_scope), lower(${query.q})) > 0)` : Prisma.empty}
    ), page AS (
      SELECT * FROM filtered ORDER BY lower(name), type, source, id LIMIT ${query.pageSize} OFFSET ${skip}
    )
    SELECT page.id, page.type, page.source, page.name, page.scope, page.editable, page.status, page.data,
      to_char(page.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS starts_at,
      to_char(page.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ends_at,
      counts.total FROM (SELECT count(*)::integer AS total FROM filtered) counts
    LEFT JOIN page ON true ORDER BY lower(page.name), page.type, page.source, page.id
  `);
}

export type PromotionSource = Source;
