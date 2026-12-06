import type { MouseEvent } from "react";

export const recordRowClass = "record-interactive cursor-pointer hover:bg-neutral-50 focus-within:bg-neutral-50 dark:hover:bg-zinc-900 dark:focus-within:bg-zinc-900";

const interactive = "button, a, input, select, textarea, label, summary, [contenteditable], [role='button'], [role='link'], [role='checkbox'], [data-record-actions]";

// The visible detail button remains the keyboard entry point and the target for focus restoration.
export function openRecordFromRow(event: MouseEvent<HTMLElement>) {
  const { target, currentTarget } = event;
  if (event.defaultPrevented || !(target instanceof Element) || !currentTarget.contains(target) ||
    target.closest(interactive) || target.ownerDocument.getSelection()?.isCollapsed === false) return;

  const trigger = currentTarget.querySelector<HTMLButtonElement>("button[data-record]");
  if (!trigger || trigger.disabled) return;
  trigger.focus({ preventScroll: true });
  trigger.click();
}
