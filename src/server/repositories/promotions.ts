import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { PromotionQuery, PromotionStatus } from "@/schemas/promotions";
import type { DataClient, Transaction } from "./database";
import type { FarePolicy } from "@/schemas/fare";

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
  name: string;
  status: PromotionStatus;
  editable: boolean;
  starts_at: Date | null;
  ends_at: Date | null;
  scope: string;
} & (
  | { type: "sale"; data: { regular: string; price: string; percent: number | null } }
  | { type: "group"; data: { min_seats: number; percent: number } }
  | { type: "voucher"; data: { value: string; kind: string; paid: number; held: number } }
);

// Counting the complete union also gives an accurate total for an out-of-range page.
export async function readPromotionPage(tx: DataClient, query: PromotionQuery, at: Date) {
  const skip = (query.page - 1) * query.pageSize;
  return tx.$queryRaw<((Source | { id: null }) & { total: number })[]>(Prisma.sql`
    WITH route_offers AS (
      SELECT t.trip_id AS id, offer.type, t.name, t.name AS scope,
        t.is_active AS editable, offer.starts_at, offer.ends_at, offer.data,
        CASE WHEN NOT t.is_active THEN 'unavailable'
             WHEN offer.ends_at <= ${at} THEN 'expired'
             WHEN offer.type = 'sale' AND (offer.data->>'price')::numeric >= t.base_price THEN 'unavailable'
             WHEN offer.starts_at > ${at} THEN 'upcoming'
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
        SELECT 'group', NULL, NULL, t.fare_policy #> '{tiers,0}'
        WHERE t.fare_policy #>> '{tiers,0,min_seats}' IS NOT NULL
      ) offer
    ), voucher_uses AS (
      SELECT voucher_id, count(*) FILTER (WHERE status = 'Paid') AS paid,
        count(*) FILTER (WHERE status = 'Pending') AS held
      FROM invoices
      WHERE voucher_id IS NOT NULL AND (status = 'Paid' OR (status = 'Pending' AND expires_at > ${at}))
      GROUP BY voucher_id
    ), voucher_scopes AS (
      SELECT vt.voucher_id, string_agg(t.name, ', ' ORDER BY t.name, t.trip_id) AS names
      FROM voucher_trips vt JOIN trips t USING (trip_id) GROUP BY vt.voucher_id
    ), offers AS (
      SELECT * FROM route_offers
      UNION ALL
      SELECT v.voucher_id, 'voucher', v.code, coalesce(s.names, 'Tất cả tuyến'), true,
        v.starts_at, v.ends_at, jsonb_build_object('kind', v.kind, 'value', v.value::text,
          'paid', coalesce(u.paid, 0), 'held', coalesce(u.held, 0)),
        CASE WHEN v.paused THEN 'paused' WHEN v.ends_at <= ${at} THEN 'expired'
             WHEN v.starts_at > ${at} THEN 'upcoming'
             WHEN coalesce(u.paid, 0) + coalesce(u.held, 0) >= v.usage_limit THEN 'exhausted'
             ELSE 'active' END
      FROM vouchers v LEFT JOIN voucher_uses u USING (voucher_id) LEFT JOIN voucher_scopes s USING (voucher_id)
    ), filtered AS (
      SELECT * FROM offers WHERE true
        ${query.type ? Prisma.sql`AND type = ${query.type}` : Prisma.empty}
        ${query.status ? Prisma.sql`AND status = ${query.status}` : Prisma.empty}
        ${query.q ? Prisma.sql`AND (strpos(lower(name), lower(${query.q})) > 0 OR strpos(lower(scope), lower(${query.q})) > 0)` : Prisma.empty}
    ), page AS (
      SELECT * FROM filtered ORDER BY lower(name), type, id LIMIT ${query.pageSize} OFFSET ${skip}
    )
    SELECT page.*, counts.total FROM (SELECT count(*)::integer AS total FROM filtered) counts
    LEFT JOIN page ON true ORDER BY lower(page.name), page.type, page.id
  `);
}

export type PromotionSource = Source;
