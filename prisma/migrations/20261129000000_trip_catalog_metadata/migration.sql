BEGIN;

ALTER TABLE public.trips
  ADD COLUMN tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD CONSTRAINT trips_tags_check CHECK (cardinality(tags) <= 6 AND array_position(tags, NULL::TEXT) IS NULL);

-- One-time backfill from the reviewed catalog snapshot. Match by provenance and preserve staff-entered difficulty.
WITH reviewed(source_url, difficulty_level, tags) AS (
  VALUES
    ('https://gotrail.vn/bus/trail-bus-ba-den/', '4', ARRAY['Đường Cột Điện', 'Dốc đá']),
    ('https://gotrail.vn/bus/bus-trail-chua-chan/', '2', ARRAY['Cây đa ba gốc', 'Chùa Bửu Quang']),
    ('https://gotrail.vn/bus/bus-trail-nui-dinh/', '2', ARRAY['Suối Tiên', 'Đỉnh La Bàn', 'Trekking rừng suối']),
    ('https://gotrail.vn/bus/trail-bus-thi-vai/', '2', ARRAY['Bậc đá', 'Rừng Thị Vải']),
    ('https://gotrail.vn/bus/trail-bus-ta-cu-ke-ga/', '2', ARRAY['Trekking rừng Tà Cú', 'Mũi Kê Gà']),
    ('https://gotrail.vn/bus/bus-trail-cat-tien/', '2', ARRAY['Đạp xe', 'Rừng nguyên sinh', 'Ghềnh Bến Cự']),
    ('https://gotrail.vn/bus/trail-bus-lao-than/', '3', ARRAY['Trekking Y Tý', 'Đồi cỏ', 'Săn mây']),
    ('https://gotrail.vn/bus/trail-bus-lang-biang/', '3', ARRAY['Rừng thông', 'Rừng rêu', 'Cao nguyên Lâm Viên'])
)
UPDATE public.trips AS trip
SET tags = reviewed.tags,
    difficulty_level = COALESCE(trip.difficulty_level, reviewed.difficulty_level)
FROM reviewed
WHERE trip.source_url = reviewed.source_url;

COMMIT;
