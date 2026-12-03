import type { FareTier } from "@/schemas/fare";

export function groupFare(price: string, seats: number, tiers: readonly FareTier[]) {
  const subtotal = BigInt(price) * BigInt(seats);
  const tier = tiers.findLast(item => item.min_seats <= seats);
  const discount = subtotal * BigInt(tier?.percent ?? 0) / BigInt(100);
  return { subtotal, tier, discount, total: subtotal - discount };
}
