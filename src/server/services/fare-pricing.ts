import "server-only";
import { hash } from "node:crypto";
import { farePolicySchema, maxVietQrAmount, type FareBreakdown, type FarePolicy, type FareQuote, type VoucherWrite } from "@/schemas/fare";
import { AppError } from "@/server/errors";
import { groupFare, inFareWindow } from "@/lib/group-fare";
import { routeSalePrice } from "@/lib/route-sale-price";

export type VoucherTerms = Pick<VoucherWrite, "code" | "kind" | "value" | "minimum">;

export function readFarePolicy(value: unknown): FarePolicy | null {
  return farePolicySchema.safeParse(value).data ?? null;
}

export function readTripFarePolicy(value: unknown, basePrice: string): FarePolicy | null {
  const policy = readFarePolicy(value);
  return policy?.sale && !routeSalePrice(basePrice, policy.sale) ? { ...policy, sale: null } : policy;
}

export function activeSalePrice(original: string, policy: FarePolicy | null, at: Date) {
  const sale = policy?.sale;
  return sale && Date.parse(sale.starts_at) <= +at && +at < Date.parse(sale.ends_at)
    ? routeSalePrice(original, sale) ?? original : original;
}

export function activeGroupTiers(policy: FarePolicy | null, at: Date) {
  return inFareWindow(policy?.tier_window, +at) ? policy?.tiers ?? [] : [];
}

export function calculateFare(input: {
  original: string; policy: FarePolicy | null; seats: number; at: Date; voucher?: VoucherTerms;
}): FareBreakdown {
  const { original, policy, seats, at, voucher } = input;
  const sale = activeSalePrice(original, policy, at);
  const subtotal = BigInt(original) * BigInt(seats);
  const { subtotal: afterSale, tier, discount: group, total: beforeVoucher } = groupFare(sale, seats, activeGroupTiers(policy, at));
  let discount = BigInt(0);
  if (voucher) {
    if (beforeVoucher < BigInt(voucher.minimum)) throw new AppError("VOUCHER_MINIMUM", 422);
    discount = voucher.kind === "percent" ? beforeVoucher * BigInt(voucher.value) / BigInt(100) : BigInt(voucher.value);
    if (discount < BigInt(1) || discount >= beforeVoucher) throw new AppError("VOUCHER_AMOUNT", 422);
  }
  const total = beforeVoucher - discount;
  return { seat_count: seats, original_unit_price: original, sale_unit_price: sale, original_subtotal: String(subtotal),
    departure_discount: String(subtotal - afterSale), group_discount: String(group), voucher_discount: String(discount),
    voucher_code: voucher?.code ?? null, group_percent: tier?.percent ?? 0, total_amount: String(total), savings_amount: String(subtotal - total) };
}

export function assertPayableFare(fare: FareBreakdown) {
  const amount = BigInt(fare.total_amount);
  if (amount < BigInt(1) || amount > maxVietQrAmount) throw new AppError("FARE_UNPAYABLE", 422);
}

export function fareQuote(departureId: number, input: Parameters<typeof calculateFare>[0], limit: number): FareQuote {
  const fare = calculateFare(input);
  assertPayableFare(fare);
  const quote_key = hash("sha256", JSON.stringify([departureId, fare]));
  const next = activeGroupTiers(input.policy, input.at).find(tier => tier.min_seats > input.seats && tier.min_seats <= limit);
  let next_tier: FareQuote["next_tier"] = null;
  if (next) {
    try {
      const estimate = calculateFare({ ...input, seats: next.min_seats });
      if (BigInt(estimate.total_amount) <= maxVietQrAmount) next_tier = { ...next, total_amount: estimate.total_amount };
    } catch (error) {
      if (!(error instanceof AppError) || !["VOUCHER_MINIMUM", "VOUCHER_AMOUNT"].includes(error.code)) throw error;
    }
  }
  return { fare, quote_key, next_tier };
}
