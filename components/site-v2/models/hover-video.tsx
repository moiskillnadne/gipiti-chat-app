"use client";

import Image from "next/image";
import { type ReactElement, useEffect, useRef, useState } from "react";

import { shouldPlayHeroVideo } from "@/lib/marketing/hero-media";

/** `navigator.connection` (Network Information API) is not in lib.dom yet. */
type NavigatorWithConnection = Navigator & {
  connection?: { saveData?: boolean };
};

type HoverVideoProps = {
  src: string;
  poster: string;
  label: string;
  sizes: string;
  isPriority?: boolean;
};

const isPlaybackAllowed = (): boolean => {
  const { connection } = navigator as NavigatorWithConnection;

  return shouldPlayHeroVideo({
    prefersReducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches,
    hasSaveData: connection?.saveData === true,
  });
};

/**
 * A clip among many on one page: a poster, sized like any other picture, until
 * the mouse or the keyboard is on its card. Only then is the clip downloaded,
 * so one plays at a time.
 */
export const HoverVideo = ({
  src,
  poster,
  label,
  sizes,
  isPriority = false,
}: HoverVideoProps): ReactElement => {
  const posterRef = useRef<HTMLImageElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    // The card is the link around the clip.
    const card = posterRef.current?.closest("a, li");
    if (!card) {
      return;
    }
    const play = (event: Event): void => {
      const isTouch =
        event instanceof PointerEvent && event.pointerType === "touch";
      if (!isTouch && isPlaybackAllowed()) {
        setIsPlaying(true);
      }
    };
    const stop = (): void => setIsPlaying(false);

    card.addEventListener("pointerenter", play);
    card.addEventListener("pointerleave", stop);
    card.addEventListener("focusin", play);
    card.addEventListener("focusout", stop);

    return () => {
      card.removeEventListener("pointerenter", play);
      card.removeEventListener("pointerleave", stop);
      card.removeEventListener("focusin", play);
      card.removeEventListener("focusout", stop);
    };
  }, []);

  return (
    <>
      <Image
        alt={label}
        fill
        priority={isPriority}
        ref={posterRef}
        sizes={sizes}
        src={poster}
      />
      {isPlaying ? <video autoPlay loop muted playsInline src={src} /> : null}
    </>
  );
};
