"use client";

import { useCallback, useEffect, useRef } from "react";

const RELEASE_EVENTS = ["pointerup", "pointercancel"] as const;

const doNothing = (): void => {
  // Nothing is waiting.
};

export type AfterClick = {
  /** Replaces a task that still waits. */
  schedule: (task: () => void) => void;
  cancel: () => void;
};

/**
 * Runs a task once the click under way has happened: a field that collapses
 * earlier moves the control above it from under the pointer.
 */
export const useAfterClick = (): AfterClick => {
  const isPointerDownRef = useRef(false);
  const cancelRef = useRef(doNothing);

  const cancel = useCallback(() => cancelRef.current(), []);

  useEffect(() => {
    const press = (): void => {
      isPointerDownRef.current = true;
    };
    const release = (): void => {
      isPointerDownRef.current = false;
    };
    document.addEventListener("pointerdown", press, true);
    for (const type of RELEASE_EVENTS) {
      document.addEventListener(type, release, true);
    }
    return () => {
      document.removeEventListener("pointerdown", press, true);
      for (const type of RELEASE_EVENTS) {
        document.removeEventListener(type, release, true);
      }
      cancel();
    };
  }, [cancel]);

  const schedule = useCallback((task: () => void) => {
    cancelRef.current();
    let timer: number | undefined;
    const stopWaiting = (): void => {
      for (const type of RELEASE_EVENTS) {
        document.removeEventListener(type, run);
      }
    };
    // The click follows the release at once, before any timer.
    const run = (): void => {
      stopWaiting();
      timer = window.setTimeout(task, 0);
    };
    cancelRef.current = () => {
      stopWaiting();
      window.clearTimeout(timer);
    };
    if (!isPointerDownRef.current) {
      run();
      return;
    }
    for (const type of RELEASE_EVENTS) {
      document.addEventListener(type, run);
    }
  }, []);

  return { schedule, cancel };
};
