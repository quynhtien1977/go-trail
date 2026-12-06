"use client";

import type { ReactNode } from "react";
import { Drawer } from "@/components/accounts/ui-parts";

export function SupplyActionDialog({ title, children, onClose, busy }: {
  title: string; children: ReactNode; onClose: () => void; busy?: boolean;
}) {
  return <Drawer title={title} onClose={onClose} busy={busy}>{children}</Drawer>;
}
