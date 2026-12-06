import { z } from "zod";

// Supply photos are loaded by the browser, not downloaded by the application server.
// CDN URLs can include query parameters and need not end in a filename extension.
export const supplyImageUrl = z.string().trim().max(2048).refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}, "Dùng URL ảnh HTTPS công khai, không kèm tên đăng nhập hoặc mật khẩu.").nullish();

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
