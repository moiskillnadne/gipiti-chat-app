"use client";

import { useRef } from "react";
import { preload } from "react-dom";

import type { LandingMediaSample } from "@/lib/marketing/model-landings/types";

import { useLandingVideoPlayback } from "./use-landing-video-playback";

type LandingVideoSampleProps = {
  /** Hero frame: its poster is the LCP candidate, so it is preloaded. */
  isPriority?: boolean;
  sample: LandingMediaSample;
  video: NonNullable<LandingMediaSample["video"]>;
};

/**
 * Decorative clip filling a result frame, cropped like the image path. The
 * poster is the first paint; the file is fetched only once the clip scrolls
 * into view and playback is allowed. The wrapper carries the alt text as an
 * image would, and `role="img"` makes the video inside it presentational.
 */
export const LandingVideoSample = ({
  isPriority = false,
  sample,
  video,
}: LandingVideoSampleProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  useLandingVideoPlayback(videoRef);
  if (isPriority) {
    preload(sample.src, { as: "image", fetchPriority: "high" });
  }

  return (
    <div aria-label={sample.alt} className="absolute inset-0" role="img">
      <video
        className="size-full object-cover"
        loop
        muted
        playsInline
        poster={sample.src}
        preload="none"
        ref={videoRef}
      >
        <source src={video.src} type={video.type} />
      </video>
    </div>
  );
};
