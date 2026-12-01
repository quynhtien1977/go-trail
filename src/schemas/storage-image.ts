import { z } from "zod";

export function storageImageUrl(folder: "fleet" | "supplies") {
  return z.string().trim().max(2048).refine((value) => {
    let url: URL;
    try { url = new URL(value); } catch { return false; }
    const prefix = `/storage/v1/object/public/gotrail-media/${folder}/`;
    const object = url.pathname.slice(prefix.length);
    return url.protocol === "https:" && /^[a-z]{20}\.supabase\.co$/.test(url.hostname)
      && !url.username && !url.password && !url.port && !url.search && !url.hash
      && url.pathname.startsWith(prefix) && /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:webp|jpe?g|png)$/i.test(object);
  }, "Dùng đường dẫn ảnh công khai trong Supabase Storage của dự án.").nullish();
}
