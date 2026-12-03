"use client";

import { Tabs as Primitive } from "@base-ui/react/tabs";
import { cn } from "@/lib/utils";

export const selectionClass = "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md px-3 text-sm font-semibold leading-tight text-neutral-700 hover:bg-neutral-100 data-active:hover:bg-green-800 aria-pressed:hover:bg-green-800 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-green-800 data-active:bg-green-800 data-active:text-white aria-pressed:bg-green-800 aria-pressed:text-white disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";

export function Tabs({ className, ...props }: Primitive.Root.Props) {
  return <Primitive.Root className={cn("flex min-w-0 flex-col gap-4", className)} {...props} />;
}

export function TabsList({ className, ...props }: Primitive.List.Props) {
  return <Primitive.List className={cn("grid grid-cols-2 gap-1 rounded-lg border border-neutral-200 bg-white p-1 [&>:last-child:nth-child(odd)]:col-span-2 sm:flex sm:flex-wrap", className)} {...props} />;
}

export function TabsTrigger({ className, ...props }: Primitive.Tab.Props) {
  return <Primitive.Tab className={cn(selectionClass, className)} {...props} />;
}

export function TabsContent({ className, ...props }: Primitive.Panel.Props) {
  return <Primitive.Panel className={cn("min-w-0 focus-visible:outline-green-800", className)} {...props} />;
}
