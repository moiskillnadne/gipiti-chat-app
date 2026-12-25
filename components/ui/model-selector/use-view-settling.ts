"use client";

import { useEffect, useState } from "react";

import type { PickerView } from "@/lib/model-picker/picker-view";

import { VIEW_ENTER_SECONDS } from "./view-frame";

/**
 * true while a new screen slides in. The menu takes no pointer then: the second
 * tap of a double tap would pick whatever came under the finger. A timer and
 * not the animation's end, so an interrupted animation cannot leave it on.
 */
export function useViewSettling(view: PickerView): boolean {
  const [settledView, setSettledView] = useState(view);

  useEffect(() => {
    const settleTimer = window.setTimeout(
      () => setSettledView(view),
      VIEW_ENTER_SECONDS * 1000
    );
    return () => window.clearTimeout(settleTimer);
  }, [view]);

  return settledView !== view;
}
