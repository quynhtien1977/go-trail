import { z } from "zod";

export const createSupplierSchema = z.strictObject({
  name: z.string().trim().min(2).max(160),
  website_url: z.url().max(2048).refine(value => /^https?:\/\//i.test(value)).nullish(),
});

export type SupplierDto = { supplier_id: number; name: string; website_url: string | null };
