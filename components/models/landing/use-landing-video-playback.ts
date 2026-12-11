"use client";

import { type RefObject, useEffect } from "react";

import { shouldPlayHeroVideo } from "@/lib/marketing/hero-media";

/** `navigator.connection` (Network Information API) is not in lib.dom yet. */
type NavigatorWithConnection = Navigator & {
  connection?: { saveData?: boolean };
};

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

type LandingVideoPlaybackContext = {
  isInView: boolean;
  prefersReducedMotion: boolean;
  hasSaveData: boolean;
};

/**
 * A sample clip plays only while it is on screen and only for visitors who did
 * not ask for less motion or less data (same rule as the hero background).
 */
export const shouldPlayLandingVideo = ({
  isInView,
  prefersReducedMotion,
  hasSaveData,
}: LandingVideoPlaybackContext): boolean =>
  isInView && shouldPlayHeroVideo({ prefersReducedMotion, hasSaveData });

/**
 * Plays the video while it intersects the viewport and pauses it when it
 * leaves. Without IntersectionObserver the poster simply stays.
 */
export const useLandingVideoPlayback = (
  videoRef: RefObject<HTMLVideoElement | null>
): void => {
  useEffect(() => {
    const video = videoRef.current;
    if (!(video && "IntersectionObserver" in window)) {
      return;
    }

    const { connection } = navigator as NavigatorWithConnection;
    const prefersReducedMotion =
      window.matchMedia(REDUCED_MOTION_QUERY).matches;
    const hasSaveData = connection?.saveData === true;

    const observer = new IntersectionObserver((entries) => {
      const isInView = entries.some((entry) => entry.isIntersecting);
      const isPlaybackWanted = shouldPlayLandingVideo({
        isInView,
        prefersReducedMotion,
        hasSaveData,
      });
      if (isPlaybackWanted) {
        // Rejects under some power-saving modes; the poster stays then.
        video.play().catch(() => {
          // Intentionally ignored.
        });
        return;
      }
      video.pause();
    });
    observer.observe(video);

    return () => observer.disconnect();
  }, [videoRef]);
};
