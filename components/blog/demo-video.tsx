"use client";

import { useEffect, useRef } from "react";

// Start a little before the clip scrolls into view.
const NEAR_VIEWPORT_MARGIN = "200px";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

type DemoVideoProps = {
  src: string;
  poster?: string;
};

/**
 * A usage demo: a muted looping clip, a light replacement for a GIF. Nothing
 * but the poster is downloaded until it is near the viewport, and it does not
 * start by itself for a reader who asked for reduced motion.
 */
export const DemoVideo = ({ src, poster }: DemoVideoProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;

    if (!video || window.matchMedia(REDUCED_MOTION_QUERY).matches) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) {
          return;
        }

        observer.disconnect();
        video.muted = true;
        video.play().catch(() => {
          // Autoplay refused (data saver, battery): the controls stay.
        });
      },
      { rootMargin: NEAR_VIEWPORT_MARGIN }
    );

    observer.observe(video);

    return () => observer.disconnect();
  }, []);

  return (
    <video
      controls
      loop
      muted
      playsInline
      poster={poster}
      preload="none"
      ref={videoRef}
      src={src}
    />
  );
};
