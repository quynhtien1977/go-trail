const vietnamPartsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export type VietnamTimestampParts = {
  date: string;
  time: string;
  full: string;
};

/**
 * Formats an ISO timestamp in `Asia/Ho_Chi_Minh` as `dd/MM/yyyy` and `HH:mm`.
 */
export function formatVietnamTimestampParts(
  iso: string | null | undefined,
): VietnamTimestampParts | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;

  let day = "";
  let month = "";
  let year = "";
  let hour = "";
  let minute = "";

  for (const part of vietnamPartsFormatter.formatToParts(parsed)) {
    if (part.type === "day") day = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "year") year = part.value;
    else if (part.type === "hour") hour = part.value === "24" ? "00" : part.value;
    else if (part.type === "minute") minute = part.value;
  }

  if (!day || !month || !year || !hour || !minute) return null;
  const date = `${day}/${month}/${year}`;
  const time = `${hour}:${minute}`;
  return { date, time, full: `${date} ${time}` };
}

/**
 * Formats an ISO timestamp in `Asia/Ho_Chi_Minh` as `dd/MM/yyyy HH:mm`, returning `fallback` when missing.
 */
export function formatVietnamTimestamp(
  iso: string | null | undefined,
  fallback = "—",
): string {
  return formatVietnamTimestampParts(iso)?.full ?? fallback;
}
