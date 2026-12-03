import "server-only";
import { createMediaStorage, readImage } from "@/server/storage/media-storage";
import { tripCoverMaxBytes, tripCoverTypes } from "@/schemas/trip-cover";
import { AppError } from "@/server/errors";
import { readBodyBytes, readJson } from "@/server/http";

export async function readTripWrite(request: Request): Promise<[input: unknown, cover?: File]> {
  const contentType = request.headers.get("content-type");
  if (contentType?.split(";")[0].trim() !== "multipart/form-data") return [await readJson(request, 65536)];
  const bytes = await readBodyBytes(request, 4 * 1024 * 1024);
  let fields: FormData;
  try {
    fields = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    throw new AppError("INVALID_INPUT", 422);
  }
  const trip = fields.get("trip");
  const cover = fields.get("cover");
  if ([...fields.keys()].some(key => key !== "trip" && key !== "cover") ||
    fields.getAll("trip").length !== 1 || fields.getAll("cover").length > 1 ||
    typeof trip !== "string" || Buffer.byteLength(trip) > 65536 || (cover !== null && typeof cover === "string")) {
    throw new AppError("INVALID_INPUT", 422);
  }
  try {
    return [JSON.parse(trip), cover ?? undefined];
  } catch {
    throw new AppError("INVALID_INPUT", 422);
  }
}

export async function storeTripCover(file: File): Promise<{ url: string; sha256: string }> {
  if (file.size > tripCoverMaxBytes) throw new AppError("TRIP_COVER_TOO_LARGE", 413);
  if (!file.size || (file.type && !tripCoverTypes.includes(file.type))) throw new AppError("TRIP_COVER_INVALID", 422);
  const image = await readImage(new Response(file)).catch(() => {
    throw new AppError("TRIP_COVER_INVALID", 422);
  });
  try {
    const storage = createMediaStorage(process.env.SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
    const object = await storage.ensureImage("trips", image);
    return { url: `${storage.base}/${object.storage_path}`, sha256: object.sha256 };
  } catch {
    throw new AppError("TRIP_COVER_UNAVAILABLE", 503);
  }
}
