import { formatVndAxisTick, type ChartTick } from "@/lib/admin-insights-ui";
import { cn } from "@/lib/utils";

export function MoneyChartGrid({ ticks, className }: { ticks: readonly ChartTick[]; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 top-0 h-full", className)}>
      {ticks.map((tick, index) => (
        <div key={tick.key} data-money-axis-value={tick.value.toString()}
          className={cn(
            "absolute inset-x-0 border-t",
            index === 0 ? "border-[#A9BCD4]" : "border-dashed border-[#D8E2EF]",
            ticks.length === 7 && index % 2 === 1 && "hidden @sm:block",
          )}
          style={{ bottom: `${tick.bottomPercent}%` }}>
          <span className="absolute -top-2.5 left-0 whitespace-nowrap bg-white pr-1 text-xs tabular-nums text-[#3D4E66]">
            {formatVndAxisTick(tick.value)}
          </span>
        </div>
      ))}
    </div>
  );
}
