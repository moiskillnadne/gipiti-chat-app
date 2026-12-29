"use client";

import { type ReactElement, useEffect, useRef } from "react";

import { shouldPlayHeroVideo } from "@/lib/marketing/hero-media";
import type { LandingVideo } from "@/lib/marketing/landing-v2-content";

/** `navigator.connection` (Network Information API) is not in lib.dom yet. */
type NavigatorWithConnection = Navigator & {
  connection?: { saveData?: boolean };
};

type VisibleVideoProps = {
  video: LandingVideo;
  /** False keeps it paused, for a view that is on screen but hidden. */
  isActive?: boolean;
  className?: string;
};

/**
 * A silent loop that plays only while it is on screen. Server-rendered as the
 * poster: nothing is downloaded before it plays, and it never plays under
 * reduced motion or Save-Data.
 */
export const VisibleVideo = ({
  video,
  isActive = true,
  className,
}: VisibleVideoProps): ReactElement => {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = videoRef.current;
    if (!(element && isActive)) {
      element?.pause();
      return;
    }
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const { connection } = navigator as NavigatorWithConnection;
    let isOnScreen = false;
    const sync = (): void => {
      const isPlaybackWanted = shouldPlayHeroVideo({
        prefersReducedMotion: motionQuery.matches,
        hasSaveData: connection?.saveData === true,
      });
      if (isOnScreen && isPlaybackWanted) {
        // Rejected under some power-saving modes: the poster stays.
        element.play().catch(() => {
          // Intentionally ignored.
        });
        return;
      }
      element.pause();
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        isOnScreen = entry.isIntersecting;
        sync();
      },
      { threshold: 0.1 }
    );
    observer.observe(element);
    motionQuery.addEventListener("change", sync);
    return () => {
      observer.disconnect();
      motionQuery.removeEventListener("change", sync);
    };
  }, [isActive]);

  return (
    <video
      aria-label={video.label}
      className={className}
      loop
      muted
      playsInline
      poster={video.poster}
      preload="none"
      ref={videoRef}
      src={video.src}
    />
  );
};
