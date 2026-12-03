export function routeSalePrice(regular: string, sale: { price: string } | { percent: number }): string | null {
  const price = BigInt(regular);
  const reduced = "price" in sale ? BigInt(sale.price) : price - price * BigInt(sale.percent) / BigInt(100);
  return reduced < price ? reduced.toString() : null;
}
