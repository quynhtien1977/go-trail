import { formatVietnamTimestampParts } from "@/lib/vietnam-time";
import { cn } from "@/lib/utils";

/**
 * Renders a single `Asia/Ho_Chi_Minh` timestamp (`dd/MM/yyyy` + `HH:mm`) with tabular digits.
 */
export function VietnamTimeCell({
  iso,
  fallback = "—",
  emphasize = false,
  className,
}: {
  iso: string | null | undefined;
  fallback?: string;
  emphasize?: boolean;
  className?: string;
}) {
  const parts = formatVietnamTimestampParts(iso);
  if (!parts) {
    return (
      <span className={cn("text-xs tabular-nums text-[#3D4E66]", className)}>
        {fallback}
      </span>
    );
  }

  return (
    <time
      dateTime={iso ?? undefined}
      title={parts.full}
      className={cn(
        "inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs tabular-nums",
        className,
      )}
    >
      <span className={cn("whitespace-nowrap", emphasize ? "font-semibold text-[#263449]" : "text-[#263449]")}>
        {parts.date}
      </span>
      <span className="whitespace-nowrap text-[#3D4E66]">{parts.time}</span>
    </time>
  );
}
