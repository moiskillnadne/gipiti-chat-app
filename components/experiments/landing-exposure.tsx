"use client";

import { useEffect, useRef } from "react";
import {
  type LandingExposureMarks,
  readLandingExposureMarks,
  reportLandingExposure,
} from "@/client/shared/experiments/report-landing-exposure";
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
  const marks = useRef<LandingExposureMarks | null>(null);

  useEffect(() => {
    if (!marks.current) {
      marks.current = readLandingExposureMarks(variant);
      reportLandingExposure(variant, marks.current);
    }

    const handlePageShow = (event: PageTransitionEvent): void => {
      if (event.persisted && marks.current) {
        reportLandingExposure(variant, marks.current);
      }
    };
    window.addEventListener("pageshow", handlePageShow);

    return () => window.removeEventListener("pageshow", handlePageShow);
  }, [variant]);

  return null;
}
