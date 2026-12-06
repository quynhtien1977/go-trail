import type { FareTier, FareWindow } from "@/schemas/fare";

export function inFareWindow(window: FareWindow | undefined, now: number) {
  return (!window?.starts_at || now >= Date.parse(window.starts_at))
    && (!window?.ends_at || now < Date.parse(window.ends_at));
}

export function groupFare(price: string, seats: number, tiers: readonly FareTier[]) {
  const subtotal = BigInt(price) * BigInt(seats);
  const tier = tiers.findLast(item => item.min_seats <= seats);
  const discount = subtotal * BigInt(tier?.percent ?? 0) / BigInt(100);
  return { subtotal, tier, discount, total: subtotal - discount };
}
