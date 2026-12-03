"use client";

import { Tabs as Primitive } from "@base-ui/react/tabs";
import { cn } from "@/lib/utils";

export type TabsTone = "default" | "backoffice";

export const selectionClass = "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md px-3 text-sm font-semibold leading-tight text-neutral-700 hover:bg-neutral-100 data-active:hover:bg-green-800 aria-pressed:hover:bg-green-800 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-green-800 data-active:bg-green-800 data-active:text-white aria-pressed:bg-green-800 aria-pressed:text-white disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";

export const backOfficeSelectionClass = "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[6px] px-3 text-sm font-semibold leading-tight text-[#3D4E66] transition-colors hover:bg-[#E8EEF8] hover:text-[#263449] data-active:bg-[#2458A6] data-active:text-white data-active:hover:bg-[#1A4280] aria-pressed:bg-[#2458A6] aria-pressed:text-white aria-pressed:hover:bg-[#1A4280] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#2458A6] disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";

export function Tabs({ className, ...props }: Primitive.Root.Props) {
  return <Primitive.Root className={cn("flex min-w-0 flex-col gap-4", className)} {...props} />;
}

export function TabsList({ tone = "default", className, ...props }: Primitive.List.Props & { tone?: TabsTone }) {
  return (
    <Primitive.List
      className={cn(
        "grid grid-cols-2 gap-1 rounded-[8px] border bg-white p-1 [&>:last-child:nth-child(odd)]:col-span-2 sm:flex sm:flex-wrap",
        tone === "backoffice" ? "border-[#D8E2EF]" : "border-neutral-200",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({ tone = "default", className, ...props }: Primitive.Tab.Props & { tone?: TabsTone }) {
  return <Primitive.Tab className={cn(tone === "backoffice" ? backOfficeSelectionClass : selectionClass, className)} {...props} />;
}

export function TabsContent({ className, ...props }: Primitive.Panel.Props) {
  return <Primitive.Panel className={cn("min-w-0 focus-visible:outline-[#2458A6]", className)} {...props} />;
}
