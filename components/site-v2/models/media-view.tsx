import Image from "next/image";
import type { ReactElement } from "react";
import { preload } from "react-dom";

import { VisibleVideo } from "@/components/landing-v2/visible-video";
import type { LandingMediaSample } from "@/lib/marketing/model-landings/types";

type MediaViewProps = {
  sample: LandingMediaSample;
  /** Layout width of the frame, for picking a responsive source. */
  sizes: string;
  /** The hero's render is the page's LCP candidate. */
  isPriority?: boolean;
};

/** A render filling its frame, which the caller positions and sizes. */
export const MediaView = ({
  sample,
  sizes,
  isPriority = false,
}: MediaViewProps): ReactElement => {
  if (!sample.video) {
    return (
      <Image
        alt={sample.alt}
        fill
        priority={isPriority}
        sizes={sizes}
        src={sample.src}
      />
    );
  }

  if (isPriority) {
    preload(sample.src, { as: "image", fetchPriority: "high" });
  }

  return (
    <VisibleVideo
      video={{ src: sample.video.src, poster: sample.src, label: sample.alt }}
    />
  );
};
