"use client";

import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, MapPin, Search, SlidersHorizontal } from "lucide-react";
import type { TripDifficultyLevel, TripSummaryDto } from "@/schemas/catalog";
import { formatVnd, FALLBACK_TRIP_IMAGE } from "@/lib/catalog-client";
import { emptyRanges, filterCatalogTrips, rangeError, tagKey, type Range, type RangeField } from "@/lib/trip-catalog-filters";
import { TripCatalogFilters } from "./trip-catalog-filters";

export function TripCatalog({ trips, phase, onRetry, layout }: {
  trips: TripSummaryDto[];
  phase: "loading" | "error" | "ready";
  onRetry: () => void;
  layout: "carousel" | "grid";
}) {
  const carousel = layout === "carousel";
  const [city, setCity] = useState("");
  const [q, setQ] = useState("");
  const [difficulty, setDifficulty] = useState<TripDifficultyLevel | "">("");
  const [tag, setTag] = useState("");
  const [ranges, setRanges] = useState(emptyRanges);
  const [appliedRanges, setAppliedRanges] = useState(emptyRanges);
  const [expanded, setExpanded] = useState(false);
  const filterId = useId();
  const [edge, setEdge] = useState({ first: true, last: true });
  const carouselRef = useRef<HTMLDivElement>(null);
  const cities = [...new Set(trips.map(trip => trip.city))].sort((a, b) => a.localeCompare(b, "vi"));
  const tags = new Map(trips.flatMap(trip => trip.tags).sort((a, b) => a.localeCompare(b, "vi")).map(value => [tagKey(value), value]));
  const count = Number(Boolean(city)) + Number(Boolean(difficulty)) + Number(Boolean(tag)) +
    Object.values(appliedRanges).filter(range => range.min || range.max).length;
  const filtered = filterCatalogTrips(trips, { q, city, difficulty, tag, ranges: appliedRanges });

  function updateRange(key: RangeField, range: Range) {
    setRanges(previous => ({ ...previous, [key]: range }));
    if (!rangeError(key, range)) setAppliedRanges(previous => ({ ...previous, [key]: range }));
  }

  useEffect(() => {
    const node = carouselRef.current;
    if (!node) return;
    node.scrollTo({ left: 0, behavior: "instant" });
    function measure() {
      if (!node) return;
      setEdge({ first: node.scrollLeft < 2, last: node.scrollLeft + node.clientWidth >= node.scrollWidth - 2 });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    node.addEventListener("scroll", measure, { passive: true });
    return () => { observer.disconnect(); node.removeEventListener("scroll", measure); };
  }, [carousel, city, q, phase, filtered.length]);

  function scroll(direction: number) {
    const node = carouselRef.current;
    const card = node?.firstElementChild;
    if (!node || !card) return;
    const distance = card.getBoundingClientRect().width + (parseFloat(getComputedStyle(node).columnGap) || 0);
    node.scrollBy({ left: direction * distance, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }

  const clearFilters = (city || q || count > 0 || Object.values(ranges).some(range => range.min || range.max)) && (
    <button type="button" onClick={() => {
      setCity(""); setQ(""); setDifficulty(""); setTag(""); setRanges(emptyRanges); setAppliedRanges(emptyRanges);
    }} className="min-h-11 w-fit shrink-0 rounded-[5px] px-2 text-sm font-semibold text-forest-dark underline underline-offset-4">
      Xóa lọc
    </button>
  );

  return (
    <div className="min-w-0 space-y-8">
      <div className={`flex flex-col rounded-2xl border border-black/10 p-4 sm:p-5 ${carousel
        ? "gap-4 bg-white/90 shadow-sm backdrop-blur-md xl:flex-row xl:items-center"
        : "gap-4 bg-white"}`}>
        <div className={carousel ? "contents" : "flex flex-wrap items-center gap-3"}>
          <label className={`relative block min-w-0 ${carousel ? "flex-1 xl:min-w-52 xl:max-w-sm" : "w-full sm:w-auto sm:flex-1"}`}>
            <span className="sr-only">Tìm tuyến</span>
            <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-neutral-500" />
            <input type="search" value={q} onChange={event => setQ(event.target.value)} placeholder="Tìm tuyến, địa danh…" maxLength={100}
              className="min-h-11 w-full rounded-xl border border-neutral-300 bg-white py-2.5 pl-10 pr-3 text-sm text-neutral-900 focus-visible:outline-2 focus-visible:outline-[#186734]" />
          </label>
          {carousel ? <div role="group" aria-label="Lọc theo tỉnh/thành" className="flex flex-wrap items-center gap-2">
            <button type="button" aria-pressed={!city} onClick={() => setCity("")}
              className={`min-h-9 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${!city
                ? "border-black bg-black text-white" : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"}`}>Tất cả</button>
            {cities.map(option => (
              <button key={option} type="button" aria-pressed={city === option} onClick={() => setCity(city === option ? "" : option)}
                className={`min-h-9 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${city === option
                  ? "border-[#186734] bg-[#186734] text-white" : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100"}`}>
                {option}
              </button>
            ))}
            {clearFilters}
          </div> : <div className="flex w-full items-center gap-3 sm:w-auto">
            <button type="button" aria-expanded={expanded} aria-controls={filterId} onClick={() => setExpanded(value => !value)}
              className="group flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-neutral-300 px-3 text-sm font-semibold text-forest-dark hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-forest-dark aria-expanded:border-forest-dark/40 aria-expanded:bg-green-50">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              Bộ lọc nâng cao
              {count > 0 && <span className="rounded-full bg-forest-dark px-2 text-xs leading-5 text-white">{count}</span>}
              <ChevronDown className="size-4 transition-transform group-aria-expanded:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </button>
            {clearFilters}
          </div>}
        </div>
        {!carousel && <TripCatalogFilters id={filterId} expanded={expanded} city={city} cities={cities} onCity={setCity}
          difficulty={difficulty} tag={tag} tags={tags} ranges={ranges} onDifficulty={setDifficulty} onTag={setTag} onRange={updateRange} />}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {carousel && <h2 className="text-2xl font-extrabold uppercase tracking-tight text-black sm:text-3xl lg:text-[35px]">Hệ thống Trail Bus cho bạn</h2>}
          <p role="status" className="mt-1 text-sm font-medium text-neutral-800">
            {phase === "loading" ? "Đang tải danh sách tuyến…" : phase === "ready" ? `Hiển thị ${filtered.length} tuyến trekking` : "Chưa tải được danh sách tuyến."}
          </p>
        </div>
        {carousel && <div className="flex flex-wrap items-center gap-3">
          <Link href="/trips" className="inline-flex min-h-11 items-center rounded-full border border-black px-4 text-sm font-bold text-black hover:bg-black hover:text-white">Xem tất cả tuyến</Link>
          {([-1, 1] as const).map(direction => {
            const Icon = direction === -1 ? ChevronLeft : ChevronRight;
            return <button key={direction} type="button" onClick={() => scroll(direction)}
              disabled={phase !== "ready" || !filtered.length || (direction === -1 ? edge.first : edge.last)}
              aria-label={direction === -1 ? "Tuyến trước" : "Tuyến tiếp theo"}
              className="flex size-11 items-center justify-center rounded-full border-[3px] border-black text-black shadow-sm transition-colors hover:bg-black hover:text-white disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-black sm:size-[50px]">
              <Icon aria-hidden="true" className="size-6 stroke-[3]" />
            </button>;
          })}
        </div>}
      </div>

      {phase === "error" && <button type="button" onClick={onRetry} className="min-h-11 rounded-[5px] border border-black bg-white px-4 text-sm font-semibold">Thử tải lại</button>}
      {phase === "loading" && <div aria-hidden="true" className="h-96 animate-pulse rounded-[5px] bg-white/65 motion-reduce:animate-none" />}
      {phase === "ready" && (filtered.length === 0
        ? <p className="rounded-[5px] bg-white px-5 py-10 text-center">Chưa tìm thấy tuyến phù hợp. Hãy đổi từ khóa hoặc điều chỉnh bộ lọc.</p>
        : <div ref={carousel ? carouselRef : undefined}
            className={carousel ? "flex snap-x snap-mandatory gap-[30px] overflow-x-auto pb-6 [scrollbar-width:thin]" : "grid gap-6 sm:grid-cols-2 xl:grid-cols-3"}
            aria-label="Danh sách tuyến trekking">
            {filtered.map(trip => <TripCard key={trip.trip_id} trip={trip} carousel={carousel} />)}
          </div>)}
    </div>
  );
}

function TripCard({ trip, carousel }: { trip: TripSummaryDto; carousel: boolean }) {
  const href = `/trips/${trip.trip_id}`;
  const tags = trip.tags.length ? trip.tags : ["Xe bus khứ hồi", "Leader dẫn đoàn"];
  const Heading = carousel ? "h3" : "h2";
  return (
    <article className={`tour-card group flex min-w-0 flex-col overflow-hidden rounded-[5px] bg-white shadow-[0_4px_8px_rgba(0,0,0,0.1)] ${carousel ? "shrink-0 basis-full snap-start md:basis-[calc((100%_-_30px)/2)] xl:basis-[calc((100%_-_60px)/3)]" : ""}`}>
      <Link href={href} aria-label={`Xem chi tiết ${trip.name}`} className="relative block aspect-[370/245] overflow-hidden bg-neutral-200 sm:aspect-auto sm:h-[245px]">
        <img src={trip.cover_image_url ?? FALLBACK_TRIP_IMAGE} alt="" className="size-full object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none" loading="lazy" />
        <span className="absolute left-3 top-3 inline-flex max-w-[calc(100%_-_1.5rem)] items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs font-bold text-white backdrop-blur-md">
          <MapPin aria-hidden="true" className="size-3 shrink-0 text-[#FEBB02]" />
          <span className="wrap-anywhere">{trip.location_name}, {trip.city}</span>
        </span>
      </Link>
      <div className="flex flex-1 flex-col p-5 sm:p-[30px]">
        <Heading className="mb-2.5 text-[22px] font-bold uppercase leading-tight text-black wrap-anywhere sm:min-h-[60px] sm:text-[25px]">{trip.name}</Heading>
        <Link href={href} aria-label={`Xem đặc điểm tuyến ${trip.name}`} className="mb-5 flex flex-wrap gap-[7px] self-start rounded-[5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#186734]">
          {tags.map(tag => <span key={tag} className="inline-flex items-center gap-[7px] rounded-[5px] bg-[#E6EAF0] px-2.5 py-1 text-sm font-bold text-black hover:bg-[#DCE3EB]">
            <Image src="/ref/i-check.svg" alt="" width={16} height={16} unoptimized className="shrink-0" />
            <span className="wrap-anywhere">{tag}</span>
          </span>)}
        </Link>
        <ul className="space-y-2 pb-5 text-[15px] font-medium text-black">
          <li className="flex items-center gap-2">
            <Image src="/ref/i-clock.svg" alt="" width={18} height={17} unoptimized className="shrink-0" />
            <span><strong>Hành trình: </strong>Xe bus khứ hồi</span>
          </li>
          <li className="flex items-center gap-2">
            <Image src="/ref/i-car.svg" alt="" width={21} height={15} unoptimized className="shrink-0" />
            <span><strong>Độ dài: </strong>{parseFloat(trip.length_km)} km</span>
          </li>
          <li className="flex items-center gap-2">
            <Image src="/ref/i-do-kho.svg" alt="" width={21} height={14} unoptimized className="shrink-0" />
            <span><strong>Độ khó: </strong>{trip.difficulty_level ? `Cấp độ ${trip.difficulty_level}/5` : "Đang cập nhật"}</span>
            {trip.difficulty_level && <Image src={`/ref/i-do-kho-${trip.difficulty_level}.svg`} alt="" width={80} height={14} unoptimized className="h-3.5 w-auto shrink-0" />}
          </li>
          <li className="flex items-center gap-2">
            <Image src="/ref/i-do-cao-dinh.svg" alt="" width={21} height={20} unoptimized className="shrink-0" />
            <span><strong>Độ cao đỉnh: </strong>{trip.peak_height_m == null ? "Đang cập nhật" : `${trip.peak_height_m.toLocaleString("vi-VN")} m`}</span>
          </li>
        </ul>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[#ccc] pt-4">
          {trip.sale_price ? (
            <span className="flex flex-wrap items-baseline gap-x-2 text-xl font-bold tabular-nums sm:text-2xl">
              <span className="text-base">Giá vé:</span>
              <del className="text-sm font-medium text-neutral-500">{formatVnd(trip.base_price)}</del>
              <span className="text-[#186734]">{formatVnd(trip.sale_price)}</span>
            </span>
          ) : (
            <span className="text-xl font-bold tabular-nums sm:text-2xl"><span className="text-base">Giá vé:</span> {formatVnd(trip.base_price)}</span>
          )}
          <Link href={href} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-[#FEBB02] px-4 text-xs font-extrabold uppercase tracking-wider text-black shadow-sm hover:bg-[#E5A800]">
            Chi tiết <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </article>
  );
}
