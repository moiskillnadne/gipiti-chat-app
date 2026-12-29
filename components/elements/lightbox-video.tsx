"use client";

/**
 * The video slide of the lightbox. The library's `Video` plugin puts the address
 * on a `<source>`, which Yandex Webvisor sends as it is: it masks the `src` of
 * `<video>` itself only. This draws the slide the same way and keeps the
 * plugin's behaviour that the gallery relies on.
 */

import {
  type KeyboardEvent,
  type PointerEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useRef,
} from "react";
import {
  CLASS_FLEX_CENTER,
  CLASS_SLIDE_WRAPPER,
  clsx,
  cssClass,
  reflow,
  useContainerRect,
  useEventCallback,
  useLightboxProps,
} from "yet-another-react-lightbox";

/** Height of Safari's control bar, where a drag scrubs and must not swipe. */
const SAFARI_CONTROLS_HEIGHT_PX = 40;
const SAFARI_AGENT = /^((?!chrome|android).)*(safari|mobile)/i;
/** Lets the slide animation end before Chromium's controls are redrawn. */
const REDRAW_MARGIN_MS = 50;

type LightboxVideoProps = {
  src: string;
  width: number;
  height: number;
  /** 0 is the slide on the screen. */
  offset: number;
};

/**
 * In full screen or picture-in-picture, the video's own keys and gestures must
 * not move the gallery, and leaving the slide ends the mode.
 */
const useFrozenNavigation = (
  videoRef: React.RefObject<HTMLVideoElement | null>,
  isCurrent: boolean
): React.RefObject<boolean> => {
  const isFrozen = useRef(false);

  useEffect(() => {
    if (!isCurrent) {
      return;
    }
    // Kept here: React clears the ref before the cleanup of an unmount runs.
    let activeVideo: HTMLVideoElement | null = null;
    const sync = (): void => {
      const video = videoRef.current;
      isFrozen.current =
        video !== null &&
        (document.fullscreenElement === video ||
          document.pictureInPictureElement === video);
      activeVideo = isFrozen.current ? video : null;
    };
    const events = [
      "fullscreenchange",
      "enterpictureinpicture",
      "leavepictureinpicture",
    ];
    for (const name of events) {
      document.addEventListener(name, sync);
    }

    return () => {
      for (const name of events) {
        document.removeEventListener(name, sync);
      }
      isFrozen.current = false;
      if (activeVideo && document.fullscreenElement === activeVideo) {
        document.exitFullscreen().catch(() => null);
      }
      if (activeVideo && document.pictureInPictureElement === activeVideo) {
        document.exitPictureInPicture().catch(() => null);
      }
    };
  }, [isCurrent, videoRef]);

  return isFrozen;
};

export const LightboxVideo = ({
  src,
  width,
  height,
  offset,
}: LightboxVideoProps) => {
  const { animation } = useLightboxProps();
  const { setContainerRef, containerRect, containerRef } = useContainerRect();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isCurrent = offset === 0;
  const isFrozen = useFrozenNavigation(videoRef, isCurrent);

  // The browser may refuse to start a video with sound: the controls remain.
  const play = useEventCallback((video: HTMLVideoElement): void => {
    if (isCurrent && video.paused) {
      video.play()?.catch(() => null);
    }
  });
  const setVideoRef = useCallback(
    (video: HTMLVideoElement | null): void => {
      videoRef.current = video;
      if (video) {
        play(video);
      }
    },
    [play]
  );

  useEffect(() => {
    if (!isCurrent) {
      videoRef.current?.pause();
    } else if (videoRef.current) {
      play(videoRef.current);
    }
  }, [isCurrent, play]);

  // Chromium draws the controls of a scaled slide wrong until a reflow.
  const redrawControls = useEventCallback(() => {
    const timeoutId = setTimeout(
      () => {
        const container = containerRef.current;
        if (container) {
          const { border } = container.style;
          container.style.border = "1px solid transparent";
          reflow(container);
          container.style.border = border;
        }
      },
      Math.max(animation.swipe, animation.navigation ?? 0) + REDRAW_MARGIN_MS
    );
    return () => clearTimeout(timeoutId);
  });

  useEffect(() => {
    if (isCurrent && "chrome" in window) {
      return redrawControls();
    }
  }, [isCurrent, redrawControls]);

  const getSize = (): { width: number; height: number } | undefined => {
    if (!containerRect) {
      return;
    }
    const isWidthBound =
      width / height > containerRect.width / containerRect.height;
    return isWidthBound
      ? {
          width: containerRect.width,
          height: Math.round((containerRect.width / width) * height),
        }
      : {
          width: Math.round((containerRect.height / height) * width),
          height: containerRect.height,
        };
  };
  const size = getSize();

  const holdWhenFrozen = (event: SyntheticEvent | KeyboardEvent): void => {
    if (isFrozen.current) {
      event.stopPropagation();
    }
  };
  const handlePointerDown = (event: PointerEvent<HTMLVideoElement>): void => {
    holdWhenFrozen(event);
    const { bottom } = event.currentTarget.getBoundingClientRect();
    if (
      SAFARI_AGENT.test(navigator.userAgent) &&
      bottom - event.clientY < SAFARI_CONTROLS_HEIGHT_PX
    ) {
      event.stopPropagation();
    }
  };

  return (
    <div
      className={clsx(
        cssClass("video_container"),
        cssClass(CLASS_FLEX_CENTER),
        cssClass(CLASS_SLIDE_WRAPPER)
      )}
      ref={setContainerRef}
      style={{ width: "100%", height: "100%", maxWidth: `${width}px` }}
    >
      {containerRect ? (
        // biome-ignore lint/a11y/useMediaCaption: generated video has no captions
        <video
          controls
          height={size?.height}
          onKeyDown={holdWhenFrozen}
          onPlay={(event) => {
            if (!isCurrent) {
              event.currentTarget.pause();
            }
          }}
          onPointerDown={handlePointerDown}
          onWheel={holdWhenFrozen}
          playsInline
          ref={setVideoRef}
          src={src}
          style={{ maxWidth: "100%", maxHeight: "100%", ...size }}
          width={size?.width}
        />
      ) : null}
    </div>
  );
};
