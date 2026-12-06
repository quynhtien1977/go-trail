import { Search } from "lucide-react";
import { useId, type ComponentProps, type ReactNode } from "react";
import { Button } from "./button";
import { filterControlClass, filterFieldClass, filterFieldsClass, filterToolbarClass } from "./filter-toolbar";
import { cn } from "@/lib/utils";

export function FilterActions({ onReset, disabled, className }: {
  onReset?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return <div className={cn("flex flex-wrap items-center gap-2", className)}>
    <Button type="submit" variant="backoffice" disabled={disabled} className="min-h-11 rounded-[6px] px-4">
      <Search aria-hidden="true" className="size-4" /> Áp dụng bộ lọc
    </Button>
    <Button type={onReset ? "button" : "reset"} variant="outline" disabled={disabled} onClick={onReset}
      className="min-h-11 rounded-[6px] border-[#B8C7DC] px-4 font-semibold text-[#263449] hover:bg-[#F3F6FB]">
      Xóa bộ lọc
    </Button>
  </div>;
}

export function FilterBar({ label, children, onApply, onReset, disabled }: {
  label: string;
  children: ReactNode;
  onApply: () => void;
  onReset: () => void;
  disabled?: boolean;
}) {
  return <form role="search" aria-label={label} className={cn(filterToolbarClass, "space-y-3")}
    onSubmit={event => { event.preventDefault(); if (!disabled) onApply(); }}>
    <fieldset disabled={disabled} className={filterFieldsClass}>{children}</fieldset>
    <FilterActions onReset={onReset} disabled={disabled} />
  </form>;
}

export function FilterSelect({ label, options, id, ...props }: Omit<ComponentProps<"select">, "children" | "className"> & {
  label: string;
  options: { value: string; label: string }[];
}) {
  const controlId = useId();
  return <div className={filterFieldClass}>
    <label htmlFor={id ?? controlId}>{label}</label>
    <select {...props} id={id ?? controlId} className={filterControlClass}>
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </div>;
}
