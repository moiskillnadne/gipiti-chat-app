"use client";

import { useCallback, useEffect, useRef } from "react";

import { type ClickWatch, createClickWatch } from "./click-watch";

export type AfterClick = Pick<ClickWatch, "schedule" | "cancel">;

/**
 * Runs a task once the click under way has happened: a field that collapses
 * earlier moves the control above it from under the pointer.
 */
export const useAfterClick = (): AfterClick => {
  const watchRef = useRef<ClickWatch | null>(null);

  useEffect(() => {
    const watch = createClickWatch(document);
    watchRef.current = watch;
    return () => {
      watch.stop();
      watchRef.current = null;
    };
  }, []);

  const schedule = useCallback((task: () => void) => {
    watchRef.current?.schedule(task);
  }, []);
  const cancel = useCallback(() => watchRef.current?.cancel(), []);

  return { schedule, cancel };
};
