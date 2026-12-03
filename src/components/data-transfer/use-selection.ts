"use client";

import { useState } from "react";
import { exportSelectionLimit } from "@/schemas/data-transfer";

// Selected rows survive paging; a new `scope` (identity or filters) starts an empty selection.
export function useSelection(scope: string) {
  const [state, setState] = useState<{ scope: string; ids: ReadonlySet<number> }>({ scope, ids: new Set() });
  const ids: ReadonlySet<number> = state.scope === scope ? state.ids : new Set<number>();

  function toggle(values: number[], checked: boolean) {
    const next = new Set(ids);
    for (const id of values) {
      if (!checked) next.delete(id);
      else if (next.size < exportSelectionLimit) next.add(id);
    }
    setState({ scope, ids: next });
  }
  return { ids, toggle };
}
