import { PlayIcon } from "lucide-react";
import Image from "next/image";
import type { CSSProperties } from "react";

import type {
  LandingMediaAspect,
  LandingMediaSample,
  ModelLandingAccent,
} from "@/lib/marketing/model-landings/types";

import { accentClasses } from "./accent-styles";
import { EmphasizedText } from "./emphasized-text";
import { LandingVideoSample } from "./landing-video-sample";

/**
 * Sizing for the hero result frame. A 9:16 frame is capped in width so a
 * portrait mockup does not tower over the hero copy next to it.
 */
export const mediaAspectClasses: Record<LandingMediaAspect, string> = {
  "16:9": "aspect-video",
  "3:2": "aspect-[3/2]",
  "1:1": "aspect-square",
  "3:4": "mx-auto aspect-[3/4] max-w-[76%]",
  "9:16": "mx-auto aspect-[9/16] max-w-[58%]",
};

type MediaResultFrameProps = {
  accent: ModelLandingAccent;
  isVideo: boolean;
  /** Scene description laid over the frame; supports `**bold**`. */
  caption: string;
  /** Sizing classes: an aspect ratio in the hero, height-bound inside a card. */
  sizeClassName: string;
  captionClassName?: string;
  /** Real render to show in the frame; without it the frame stays abstract. */
  sample?: LandingMediaSample;
  /** Layout width of the frame, for picking a responsive source. */
  imageSizes?: string;
  /** Set on the hero frame only — its render is the page's LCP candidate. */
  isPriority?: boolean;
  frameStyle?: CSSProperties;
};

/**
 * Frame holding a generated image or video result. Image landings ship real
 * renders from the model they describe; video landings play a short muted clip
 * (poster first) when the sample has one. Any frame without a sample falls back
 * to an abstract accent gradient.
 */
export const MediaResultFrame = ({
  accent,
  isVideo,
  caption,
  sizeClassName,
  captionClassName = "text-[12.5px]",
  sample,
  imageSizes,
  isPriority = false,
  frameStyle,
}: MediaResultFrameProps) => (
  <div
    className={`relative overflow-hidden rounded-xl border border-white/10 ${accentClasses[accent].mediaCanvas} ${sizeClassName}`}
    style={frameStyle}
  >
    {sample?.video ? (
      <LandingVideoSample
        isPriority={isPriority}
        sample={sample}
        video={sample.video}
      />
    ) : sample ? (
      <Image
        alt={sample.alt}
        className="object-cover"
        fill
        priority={isPriority}
        sizes={imageSizes}
        src={sample.src}
      />
    ) : (
      <>
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_28%_22%,rgba(255,255,255,0.35),transparent_58%)]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_80%_78%,rgba(9,9,11,0.5),transparent_62%)]"
        />
      </>
    )}
    <div
      aria-hidden="true"
      className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-zinc-950/90 to-transparent ${
        sample ? "h-2/5 via-zinc-950/45" : "h-3/5"
      }`}
    />

    {isVideo && !sample?.video ? (
      <>
        <div
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center"
        >
          <span className="flex size-11 items-center justify-center rounded-full border border-white/40 bg-zinc-950/35 pl-0.5 text-white backdrop-blur-[2px]">
            <PlayIcon className="size-4.5 fill-current" />
          </span>
        </div>
        <div
          aria-hidden="true"
          className="absolute inset-x-3 bottom-2.5 h-1 overflow-hidden rounded-full bg-white/25"
        >
          <span className="block h-full w-1/3 rounded-full bg-white/85" />
        </div>
      </>
    ) : null}

    <p
      className={`absolute inset-x-0 bottom-0 px-3.5 text-zinc-100 leading-snug ${isVideo ? "pb-5" : "pb-3"} ${captionClassName}`}
    >
      <EmphasizedText text={caption} />
    </p>
  </div>
);
