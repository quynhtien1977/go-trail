"use client";

import { Select } from "@base-ui/react/select";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { filterControlClass } from "@/components/ui/filter-toolbar";
import { cn } from "@/lib/utils";
import { FieldLabel } from "./shared";

export type AssetOption = { value: string; label: string; detail?: string; imageUrl?: string | null };

function AssetThumbnail({ src, icon: Icon }: { src?: string | null; icon: LucideIcon }) {
  const [failed, setFailed] = useState(false);
  return <span aria-hidden="true" className="grid h-9 w-12 shrink-0 place-items-center overflow-hidden rounded-[5px] bg-neutral-100 text-neutral-600">
    {src && !failed ? <Image src={src} alt="" width={48} height={36} unoptimized referrerPolicy="no-referrer"
      onError={() => setFailed(true)} className="h-full w-full object-cover" /> : <Icon className="size-4" />}
  </span>;
}

function AssetText({ option }: { option: AssetOption }) {
  return <span className="block min-w-0 wrap-anywhere">
    <span className="block text-sm font-semibold">{option.label}</span>
    {option.detail && <span className="block text-xs text-neutral-600">{option.detail}</span>}
  </span>;
}

export function AssetSelectField({ id, label, value, onChange, options, icon, placeholder, required, disabled }: {
  id: string; label: string; value: string; onChange: (value: string) => void; options: AssetOption[];
  icon: LucideIcon; placeholder: string; required?: boolean; disabled?: boolean;
}) {
  const selected = options.find(option => option.value === value);
  const trigger = useRef<HTMLButtonElement>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLElement>();
  return <div className="min-w-0 space-y-1.5">
    <FieldLabel htmlFor={id} required={required}>{label}</FieldLabel>
    <Select.Root<string> value={value || null} onValueChange={next => onChange(next ?? "")}
      required={required} disabled={disabled || options.length === 0} modal={false}
      onOpenChange={open => {
        if (open) setPortalContainer(trigger.current?.closest<HTMLElement>('[role="dialog"]') ?? undefined);
      }}>
      <Select.Trigger id={id} ref={trigger} className={cn(filterControlClass, "flex items-center justify-between gap-2 text-left")}>
        <Select.Value className="flex min-w-0 flex-1 items-center gap-2">
          {selected ? <><AssetThumbnail key={selected.imageUrl} src={selected.imageUrl} icon={icon} /><AssetText option={selected} /></> : placeholder}
        </Select.Value>
        <Select.Icon className="shrink-0"><ChevronDown aria-hidden="true" className="size-4" /></Select.Icon>
      </Select.Trigger>
      <Select.Portal container={portalContainer}>
        <Select.Positioner positionMethod="fixed" sideOffset={4} align="start" alignItemWithTrigger={false}
          className="z-50 w-(--anchor-width) max-w-(--available-width)">
          <Select.Popup className="rounded-[5px] border border-neutral-300 bg-white text-[#212529]">
            <Select.List aria-label={label} className="max-h-[min(20rem,var(--available-height))] overflow-y-auto overscroll-contain p-1">
              {options.map(option => <Select.Item key={option.value} value={option.value} label={option.label}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[4px] px-2 py-1.5 outline-none data-highlighted:bg-neutral-100 data-selected:bg-green-50">
                <AssetThumbnail src={option.imageUrl} icon={icon} />
                <Select.ItemText className="min-w-0 flex-1"><AssetText option={option} /></Select.ItemText>
                <Select.ItemIndicator className="shrink-0 text-[#186734]"><Check aria-hidden="true" className="size-4" /></Select.ItemIndicator>
              </Select.Item>)}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  </div>;
}
