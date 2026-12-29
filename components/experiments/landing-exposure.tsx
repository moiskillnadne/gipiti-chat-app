"use client";

import { useEffect, useRef } from "react";
import { reportLandingExposure } from "@/client/shared/experiments/report-landing-exposure";
import type { LandingVariant } from "@/lib/experiments/landing-experiment";

type LandingExposureProps = {
  /** The page this is mounted on: a static page knows its own variant. */
  variant: LandingVariant;
};

/**
 * Records that a visitor saw a home page: once per page view, and again when
 * the page comes back from the back/forward cache. Mount it on both pages.
 */
export function LandingExposure({ variant }: LandingExposureProps): null {
  const hasReported = useRef(false);

  useEffect(() => {
    if (!hasReported.current) {
      hasReported.current = true;
      reportLandingExposure(variant);
    }

    const handlePageShow = (event: PageTransitionEvent): void => {
      if (event.persisted) {
        reportLandingExposure(variant);
      }
    };
    window.addEventListener("pageshow", handlePageShow);

    return () => window.removeEventListener("pageshow", handlePageShow);
  }, [variant]);

  return null;
}
