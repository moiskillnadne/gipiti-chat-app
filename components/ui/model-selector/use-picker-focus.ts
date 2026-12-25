"use client";

import { type RefObject, useEffect, useRef } from "react";

import type { PickerView } from "@/lib/model-picker/picker-view";

type UsePickerFocusArgs = {
  view: PickerView;
  previousView: PickerView | null;
  direction: 1 | -1;
  isPhone: boolean;
};

/**
 * Focus follows the screens: deeper, to the back button (the desktop's full
 * list: the search field); back, to the row the screen was opened from.
 */
export function usePickerFocus({
  view,
  previousView,
  direction,
  isPhone,
}: UsePickerFocusArgs): RefObject<HTMLDivElement> {
  const rootRef = useRef<HTMLDivElement>(null);
  const focusedViewRef = useRef(view);

  useEffect(() => {
    if (focusedViewRef.current === view) {
      return;
    }
    focusedViewRef.current = view;

    let selector = `[data-picker-opens="${previousView}"]`;
    if (direction === 1) {
      selector =
        view === "all" && !isPhone ? "input" : `[data-picker-back="${view}"]`;
    }
    // Without `preventScroll` the browser scrolls the clipped, sliding box.
    rootRef.current
      ?.querySelector<HTMLElement>(selector)
      ?.focus({ preventScroll: true });
  }, [view, previousView, direction, isPhone]);

  return rootRef;
}
