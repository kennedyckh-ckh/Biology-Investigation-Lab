"use client";
import { useEffect } from "react";

/*
 * Discourages copying task questions into AI tools.
 * Elements marked with the `no-copy` class can't be selected, copied, cut, dragged or opened with the right-click menu,
 * and a page-wide copy (for example Ctrl+A then Ctrl+C) leaves them out.
 * This is a deterrent, not a guarantee: a student can still retype the text, take a photo or use another device.
 */
export const NO_COPY_MESSAGE = "Copying the task text is turned off. Read the questions and answer them in your own words.";

function inNoCopy(node: Node | null): boolean {
  const el = node instanceof Element ? node : node?.parentElement;
  // Students must be able to select and edit their own answers, even inside the no-copy task area.
  if (el?.closest("input, textarea, select")) return false;
  return !!el?.closest(".no-copy");
}

function selectionTouchesNoCopy(): boolean {
  const sel = document.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
  for (let i = 0; i < sel.rangeCount; i++) {
    const range = sel.getRangeAt(i);
    if (inNoCopy(range.startContainer) || inNoCopy(range.endContainer)) return true;
    for (const el of document.querySelectorAll(".no-copy")) if (range.intersectsNode(el)) return true;
  }
  return false;
}

export function useNoCopy(onBlocked?: () => void) {
  useEffect(() => {
    const block = (e: Event) => {
      const target = e.target as Node | null;
      if (inNoCopy(target) || ((e.type === "copy" || e.type === "cut") && selectionTouchesNoCopy())) {
        e.preventDefault();
        if (e.type !== "selectstart" && e.type !== "dragstart") onBlocked?.();
      }
    };
    const events = ["copy", "cut", "contextmenu", "dragstart", "selectstart"] as const;
    events.forEach((t) => document.addEventListener(t, block, true));
    return () => events.forEach((t) => document.removeEventListener(t, block, true));
  }, [onBlocked]);
}
