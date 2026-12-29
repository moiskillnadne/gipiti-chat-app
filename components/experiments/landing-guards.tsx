"use client";

import { onCLS, onINP, onLCP } from "next/dist/compiled/web-vitals";
import { useEffect } from "react";

import { track } from "@/client/shared/analytics/analytics";
import { createSpeedReport } from "@/client/shared/experiments/landing-speed";
import { LANDING_PATH } from "@/lib/experiments/landing-experiment";

const MAX_ERRORS_PER_VIEW = 3;

// One per document: the vitals are the document's, and their observers cannot
// be taken off again.
const speed = createSpeedReport();
let isObserving = false;

/** A home page reached by a client navigation has no load of its own. */
const wasDocumentLoadedHere = (): boolean => {
  const [navigation] = performance.getEntriesByType("navigation");

  return navigation
    ? new URL(navigation.name).pathname === LANDING_PATH
    : false;
};

const observeSpeed = (): void => {
  if (isObserving || !wasDocumentLoadedHere()) {
    return;
  }
  isObserving = true;
  // Every change, so that leaving for another page still has the latest values.
  for (const observe of [onLCP, onCLS, onINP]) {
    observe(speed.record, { reportAllChanges: true });
  }
};

/**
 * The guards of the home page test, mounted by both pages: how fast the page
 * was (`page_speed_measured`) and whether it broke (`page_error_occurred`,
 * without the message).
 */
export function LandingGuards(): null {
  useEffect(() => {
    observeSpeed();
    let errorCount = 0;

    const report = (kind: "error" | "rejection"): void => {
      if (errorCount < MAX_ERRORS_PER_VIEW) {
        errorCount += 1;
        track("page_error_occurred", { kind });
      }
    };
    const handleError = (): void => report("error");
    const handleRejection = (): void => report("rejection");
    const handleVisibility = (): void => {
      if (document.visibilityState === "hidden") {
        speed.send();
      }
    };
    const handlePageShow = (event: PageTransitionEvent): void => {
      if (event.persisted) {
        errorCount = 0;
        speed.reset();
      }
    };

    window.addEventListener("error", handleError);
    window.addEventListener("unhandledrejection", handleRejection);
    window.addEventListener("pagehide", speed.send);
    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("error", handleError);
      window.removeEventListener("unhandledrejection", handleRejection);
      window.removeEventListener("pagehide", speed.send);
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibility);
      // Leaving the home page within the tab.
      speed.send();
    };
  }, []);

  return null;
}
