"use client";

import { useEffect, useRef } from "react";
import {
  type ExposureMarks,
  readExposureMarks,
  reportExposure,
} from "@/client/shared/experiments/report-exposure";
import type { SiteVariant } from "@/lib/experiments/site-experiment";

type ExposureProps = {
  /** The page this is mounted on: a static page knows its own variant. */
  variant: SiteVariant;
};

/**
 * Records that a visitor saw a page of the test: once per page view, and again
 * when the page comes back from the back/forward cache. `SiteExperiment` mounts
 * it.
 */
export function Exposure({ variant }: ExposureProps): null {
  const marks = useRef<ExposureMarks | null>(null);

  useEffect(() => {
    if (!marks.current) {
      marks.current = readExposureMarks(variant);
      reportExposure(variant, marks.current);
    }

    const handlePageShow = (event: PageTransitionEvent): void => {
      if (event.persisted && marks.current) {
        reportExposure(variant, marks.current);
      }
    };
    window.addEventListener("pageshow", handlePageShow);

    return () => window.removeEventListener("pageshow", handlePageShow);
  }, [variant]);

  return null;
}
