import type { TripDifficultyLevel, TripSummaryDto } from "@/schemas/catalog";

export type Range = { min: string; max: string };
export const rangeFields = [
  { key: "length_km", label: "Cự ly (km)", step: "0.01" },
  { key: "peak_height_m", label: "Độ cao đỉnh (m)", step: "1" },
  { key: "base_price", label: "Giá vé hiển thị (VNĐ)", step: "1" },
] as const;
export type RangeField = (typeof rangeFields)[number]["key"];
export type TripRanges = Record<RangeField, Range>;
export const emptyRanges: TripRanges = {
  length_km: { min: "", max: "" },
  peak_height_m: { min: "", max: "" },
  base_price: { min: "", max: "" },
};

function searchText(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

export function tagKey(tag: string) {
  return tag.normalize("NFC").toLocaleLowerCase("vi");
}

export function rangeError(field: RangeField, { min, max }: Range): string | undefined {
  const pattern = field === "length_km" ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/;
  if ([min, max].some(value => value !== "" && (!pattern.test(value) || !Number.isSafeInteger(Math.trunc(Number(value)))))) {
    return field === "length_km" ? "Nhập số từ 0, tối đa 2 chữ số thập phân." : "Nhập số nguyên từ 0.";
  }
  if (min !== "" && max !== "" && Number(min) > Number(max)) return "Giá trị từ phải nhỏ hơn hoặc bằng giá trị đến.";
}

export function filterCatalogTrips(trips: readonly TripSummaryDto[], filters: {
  q: string; city: string; difficulty: TripDifficultyLevel | ""; tag: string; ranges: TripRanges;
}) {
  const term = searchText(filters.q.trim());
  return trips.filter(trip =>
    (!filters.city || trip.city === filters.city) &&
    (!filters.difficulty || trip.difficulty_level === filters.difficulty) &&
    (!filters.tag || trip.tags.some(tag => tagKey(tag) === filters.tag)) &&
    searchText([trip.name, trip.city, trip.location_name, ...trip.tags].join(" ")).includes(term) &&
    rangeFields.every(({ key }) => {
      const { min, max } = filters.ranges[key];
      if (min === "" && max === "") return true;
      const value = key === "base_price" ? trip.sale_price ?? trip.base_price : trip[key];
      return value !== null && (min === "" || Number(value) >= Number(min)) && (max === "" || Number(value) <= Number(max));
    })
  );
}
