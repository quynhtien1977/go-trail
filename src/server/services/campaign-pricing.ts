import "server-only";
import type { DataClient } from "@/server/repositories/database";
import { campaignStorageAvailable, findTripsCampaigns } from "@/server/repositories/promotion-campaigns";
import type { FarePolicy } from "@/schemas/fare";
import type { TripCampaignMeta } from "@/schemas/promotions";
import { readFarePolicy, readTripFarePolicy } from "./fare-pricing";

export function campaignWindow(kind: string, policy: FarePolicy) {
  const window = kind === "sale" ? policy.sale : policy.tier_window;
  return { start: window?.starts_at ? Date.parse(window.starts_at) : -Infinity,
    end: window?.ends_at ? Date.parse(window.ends_at) : Infinity };
}

export async function tripCampaignPricing(db: DataClient,
  trips: { trip_id: number; base_price: { toFixed(digits: number): string }; fare_policy: unknown }[], at: Date) {
  const links = trips.length && await campaignStorageAvailable(db)
    ? await findTripsCampaigns(db, trips.map(trip => trip.trip_id)) : [];
  const result = new Map<number, { policy: FarePolicy | null;
    campaignIds: Partial<Record<"sale" | "group", number>>;
    scheduledCampaignIds: Partial<Record<"sale" | "group", number>>;
    scheduledCampaignMeta: Partial<Record<"sale" | "group", TripCampaignMeta>> }>();
  for (const trip of trips) {
    const legacy = readFarePolicy(trip.fare_policy);
    let policy: FarePolicy = legacy ?? { sale: null, tiers: [] };
    const campaignIds: Partial<Record<"sale" | "group", number>> = {};
    const scheduledCampaignIds: Partial<Record<"sale" | "group", number>> = {};
    const scheduledCampaignMeta: Partial<Record<"sale" | "group", TripCampaignMeta>> = {};
    for (const kind of ["sale", "group"] as const) {
      const linked = links.filter(link => link.trip_id === trip.trip_id && link.campaign.kind === kind);
      if (!linked.length) continue;
      // An expired campaign must never resurrect a legacy discount of the same kind.
      policy = kind === "sale" ? { ...policy, sale: null } : { sale: policy.sale, tiers: [] };
      const candidates = linked.flatMap(link => {
        const terms = readFarePolicy(link.campaign.policy);
        if (!terms) return [];
        const window = campaignWindow(kind, terms);
        return window.end > +at ? [{ ...link, terms, ...window }] : [];
      }).sort((a, b) => a.start - b.start || a.campaign_id - b.campaign_id);
      // Include the next scheduled offer for countdowns; fare calculation still enforces its start.
      const chosen = candidates[0];
      if (!chosen) continue;
      scheduledCampaignIds[kind] = chosen.campaign_id;
      const windowRef = kind === "sale" ? chosen.terms.sale : chosen.terms.tier_window;
      scheduledCampaignMeta[kind] = {
        campaign_id: chosen.campaign_id,
        name: chosen.campaign.name,
        status: chosen.start <= +at ? "active" : "upcoming",
        starts_at: windowRef?.starts_at ?? null,
        ends_at: windowRef?.ends_at ?? null,
      };
      policy = kind === "sale" ? { ...policy, sale: chosen.terms.sale }
        : { sale: policy.sale, tiers: chosen.terms.tiers,
          ...(chosen.terms.tier_window ? { tier_window: chosen.terms.tier_window } : {}) };
      if (chosen.start <= +at) campaignIds[kind] = chosen.campaign_id;
    }
    result.set(trip.trip_id, { policy: policy.sale || policy.tiers.length
      ? readTripFarePolicy(policy, trip.base_price.toFixed(0)) : null, campaignIds, scheduledCampaignIds, scheduledCampaignMeta });
  }
  return result;
}
