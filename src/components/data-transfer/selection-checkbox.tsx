"use client";

export function SelectionCheckbox({ label, checked, indeterminate = false, onChange }: {
  label: string; checked: boolean; indeterminate?: boolean; onChange: (checked: boolean) => void;
}) {
  return <input type="checkbox" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)}
    ref={(node) => { if (node) node.indeterminate = indeterminate; }}
    className="size-4 cursor-pointer accent-[#2458A6]" />;
}
