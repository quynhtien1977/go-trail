import { tripDifficultyLevels, type TripDifficultyLevel } from "@/schemas/catalog";
import { rangeError, rangeFields, type Range, type RangeField, type TripRanges } from "@/lib/trip-catalog-filters";

const control = "min-h-11 w-full min-w-0 rounded-[8px] border border-neutral-300 bg-white px-3 text-sm font-medium text-neutral-900 focus-visible:outline-2 focus-visible:outline-forest-dark";

export function TripCatalogFilters({ id, expanded, city, cities, onCity, difficulty, tag, tags, ranges, onDifficulty, onTag, onRange }: {
  id: string;
  expanded: boolean;
  city: string;
  cities: readonly string[];
  onCity: (value: string) => void;
  difficulty: TripDifficultyLevel | "";
  tag: string;
  tags: ReadonlyMap<string, string>;
  ranges: TripRanges;
  onDifficulty: (value: TripDifficultyLevel | "") => void;
  onTag: (value: string) => void;
  onRange: (key: RangeField, range: Range) => void;
}) {
  return (
    <div id={id} hidden={!expanded} className="border-t border-neutral-200 pt-4">
      <div className="grid gap-3 md:grid-cols-3 md:gap-4">
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
          <span>Tỉnh/thành</span>
          <select value={city} onChange={event => onCity(event.target.value)} className={control}>
            <option value="">Tất cả tỉnh/thành</option>
            {cities.map(option => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
          <span>Độ khó</span>
          <select value={difficulty} onChange={event => onDifficulty(event.target.value as TripDifficultyLevel | "")} className={control}>
            <option value="">Tất cả cấp độ</option>
            {tripDifficultyLevels.map(level => <option key={level} value={level}>Cấp {level}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
          <span>Đặc điểm tuyến</span>
          <select value={tag} onChange={event => onTag(event.target.value)} className={control}>
            <option value="">Tất cả đặc điểm</option>
            {Array.from(tags, ([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-4 grid gap-3 border-t border-neutral-200 pt-4 md:grid-cols-3 md:gap-4">
        {rangeFields.map(({ key, label, step }) => {
          const error = rangeError(key, ranges[key]);
          const errorId = `${id}-${key}-error`;
          return (
            <fieldset key={key} className="min-w-0">
              <legend className="mb-1.5 text-sm font-semibold">{label}</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["min", "max"] as const).map(bound => (
                  <label key={bound} className="grid min-w-0 gap-1">
                    <span className="text-xs text-neutral-600">{bound === "min" ? "Từ" : "Đến"}</span>
                    <input inputMode={step === "1" ? "numeric" : "decimal"} maxLength={16}
                      value={ranges[key][bound]} aria-invalid={error ? true : undefined}
                      aria-describedby={error ? errorId : undefined}
                      onChange={event => onRange(key, { ...ranges[key], [bound]: event.target.value.replaceAll(",", ".") })}
                      className={control} />
                  </label>
                ))}
              </div>
              {error && <p id={errorId} role="status" className="mt-1 text-sm text-red-700">{error}</p>}
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}
