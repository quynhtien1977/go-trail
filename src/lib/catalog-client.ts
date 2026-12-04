import type {
  TripDto,
  TripSummaryDto,
  PickupDto,
  DepartureDto,
  Page,
  TripInput,
  TripPatch,
} from "@/schemas/catalog";
import { getLegacyMediaUrl } from "@/lib/legacy-media";

export const FALLBACK_TRIP_IMAGE = getLegacyMediaUrl(
  "shared-bus-background",
  "https://anqtlegcsrqzqenytrjo.supabase.co/storage/v1/object/public/gotrail-media/site/banners/d7cf75bcc0e815c69d0988e6cdee4add198766fc1dbac81e8c408049ccad1db8.webp"
);

/**
 * Formats Decimal/string VND amount into readable Vietnamese currency format.
 */
export function formatVnd(amount: string | number): string {
  try {
    const num = typeof amount === "string" ? parseInt(amount, 10) : amount;
    if (Number.isNaN(num)) return "0 đ";
    return `${num.toLocaleString("vi-VN")} đ`;
  } catch {
    return `${amount} đ`;
  }
}

export function departurePriceAt(departure: Pick<DepartureDto, "price" | "original_price" | "sale">, now: number) {
  const { price, original_price, sale } = departure;
  if (!sale) return { price, original: original_price };
  const regular = original_price ?? price;
  return Date.parse(sale.starts_at) <= now && now < Date.parse(sale.ends_at)
    ? { price: sale.price, original: regular } : { price: regular, original: undefined };
}

/**
 * Formats UTC ISO string to Vietnam date/time string (Asia/Ho_Chi_Minh).
 */
export function formatVietnamDateTime(
  utcIso: string,
  options?: Intl.DateTimeFormatOptions
): string {
  try {
    const date = new Date(utcIso);
    return date.toLocaleString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      ...options,
    });
  } catch {
    return utcIso;
  }
}

// ---------------------------------------------------------------------------
// PUBLIC API CALLS
// ---------------------------------------------------------------------------

export async function fetchPublicTrips(params?: {
  page?: number;
  pageSize?: number;
  q?: string;
  city?: string;
}, signal?: AbortSignal): Promise<Page<TripSummaryDto>> {
  const query = new URLSearchParams();
  if (params?.page) query.set("page", String(params.page));
  if (params?.pageSize) query.set("pageSize", String(params.pageSize));
  if (params?.q?.trim()) query.set("q", params.q.trim());
  if (params?.city?.trim()) query.set("city", params.city.trim());

  const res = await fetch(`/api/trips?${query.toString()}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal,
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Lỗi tải danh sách tuyến (${res.status})`
    );
  }

  const json = await res.json();
  return json.data;
}

export async function fetchPublicTripDetail(
  id: number | string
): Promise<TripDto> {
  const res = await fetch(`/api/trips/${id}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Không tìm thấy tuyến trekking (#${id})`
    );
  }

  const json = await res.json();
  return json.data;
}

export async function fetchPublicTripPickupsPage(
  tripId: number | string,
  params?: { page?: number; pageSize?: number }
): Promise<Page<PickupDto>> {
  const query = new URLSearchParams();
  if (params?.page) query.set("page", String(params.page));
  if (params?.pageSize) query.set("pageSize", String(params.pageSize));
  const queryString = query.toString() ? `?${query.toString()}` : "";

  const res = await fetch(`/api/trips/${tripId}/pickups${queryString}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Không thể tải điểm đón (${res.status})`
    );
  }

  const json = await res.json();
  return json.data;
}

export async function fetchPublicTripPickups(
  tripId: number | string,
  params?: { page?: number; pageSize?: number }
): Promise<PickupDto[]> {
  const page = await fetchPublicTripPickupsPage(tripId, {
    pageSize: 50,
    ...params,
  });
  return page.items || [];
}

export async function fetchPublicTripDeparturesPage(
  tripId: number | string,
  params?: { page?: number; pageSize?: number; signal?: AbortSignal }
): Promise<Page<DepartureDto>> {
  const query = new URLSearchParams();
  if (params?.page) query.set("page", String(params.page));
  if (params?.pageSize) query.set("pageSize", String(params.pageSize));
  const queryString = query.toString() ? `?${query.toString()}` : "";

  const res = await fetch(`/api/trips/${tripId}/departures${queryString}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: params?.signal,
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Không thể tải lịch khởi hành (${res.status})`
    );
  }

  const json = await res.json();
  return json.data;
}

export async function fetchPublicTripDepartures(
  tripId: number | string,
  params?: { page?: number; pageSize?: number }
): Promise<DepartureDto[]> {
  const page = await fetchPublicTripDeparturesPage(tripId, {
    pageSize: 50,
    ...params,
  });
  return page.items || [];
}

// ---------------------------------------------------------------------------
// STAFF MANAGEMENT API CALLS (RouteMgr & Admin)
// ---------------------------------------------------------------------------

export async function fetchStaffTrips(params?: {
  page?: number;
  pageSize?: number;
  view?: "options";
}): Promise<Page<TripSummaryDto>> {
  const query = new URLSearchParams();
  if (params?.page) query.set("page", String(params.page));
  if (params?.pageSize) query.set("pageSize", String(params.pageSize));
  if (params?.view) query.set("view", params.view);

  const res = await fetch(`/api/staff/trips?${query.toString()}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message ||
        `Lỗi tải danh sách quản lý tuyến (${res.status})`
    );
  }

  const json = await res.json();
  return json.data;
}

function tripWrite(data: TripInput | TripPatch, cover?: File) {
  const value = JSON.stringify(data);
  if (!cover) return { body: value, headers: { "Content-Type": "application/json", Accept: "application/json" } };
  const body = new FormData();
  body.set("trip", value);
  body.set("cover", cover);
  return { body, headers: new Headers({ Accept: "application/json" }) };
}

export async function createStaffTrip(data: TripInput, cover?: File): Promise<TripDto> {
  const res = await fetch("/api/staff/trips", {
    method: "POST",
    ...tripWrite(data, cover),
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Không thể tạo mới tuyến (${res.status})`
    );
  }

  const json = await res.json();
  return json.data;
}

export async function updateStaffTrip(
  id: number,
  data: TripPatch,
  cover?: File,
): Promise<TripDto> {
  const res = await fetch(`/api/staff/trips/${id}`, {
    method: "PATCH",
    ...tripWrite(data, cover),
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Không thể cập nhật tuyến (${res.status})`
    );
  }

  const json = await res.json();
  return json.data;
}

export async function retireStaffTrip(id: number): Promise<TripDto> {
  const res = await fetch(`/api/staff/trips/${id}`, {
    method: "DELETE",
    headers: { Accept: "application/json" },
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Không thể tạm ẩn tuyến (#${id})`
    );
  }

  const json = await res.json();
  return json.data;
}

export async function fetchStaffPickupsPage(
  tripId: number,
  params?: { page?: number; pageSize?: number; view?: "options" }
): Promise<Page<PickupDto>> {
  const query = new URLSearchParams();
  if (params?.page) query.set("page", String(params.page));
  if (params?.pageSize) query.set("pageSize", String(params.pageSize));
  if (params?.view) query.set("view", params.view);
  const queryString = query.toString() ? `?${query.toString()}` : "";

  const res = await fetch(`/api/staff/trips/${tripId}/pickups${queryString}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Lỗi tải điểm đón quản lý (${res.status})`
    );
  }

  const json = await res.json();
  return json.data;
}

export async function fetchStaffPickups(
  tripId: number,
  params?: { page?: number; pageSize?: number }
): Promise<PickupDto[]> {
  const page = await fetchStaffPickupsPage(tripId, {
    pageSize: 50,
    ...params,
  });
  return page.items || [];
}

export async function createStaffPickup(
  tripId: number,
  data: { name: string; address: string }
): Promise<PickupDto> {
  const res = await fetch(`/api/staff/trips/${tripId}/pickups`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Không thể tạo điểm đón (${res.status})`
    );
  }

  const json = await res.json();
  return json.data;
}

export async function updateStaffPickup(
  tripId: number,
  pickupId: number,
  data: { name?: string; address?: string; is_active?: boolean }
): Promise<PickupDto> {
  const res = await fetch(`/api/staff/trips/${tripId}/pickups/${pickupId}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Không thể cập nhật điểm đón (${res.status})`
    );
  }

  const json = await res.json();
  return json.data;
}

export async function retireStaffPickup(
  tripId: number,
  pickupId: number
): Promise<PickupDto> {
  const res = await fetch(`/api/staff/trips/${tripId}/pickups/${pickupId}`, {
    method: "DELETE",
    headers: { Accept: "application/json" },
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(
      errorBody?.error?.message || `Không thể tạm ẩn điểm đón (${res.status})`
    );
  }

  const json = await res.json();
  return json.data;
}
