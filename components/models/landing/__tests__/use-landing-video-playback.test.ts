import { afterEach, describe, expect, it, vi } from "vitest";

import { shouldPlayLandingVideo } from "../use-landing-video-playback";

describe("shouldPlayLandingVideo", () => {
  it("plays when in view and nothing restricts motion or data", () => {
    const result = shouldPlayLandingVideo({
      isInView: true,
      prefersReducedMotion: false,
      hasSaveData: false,
    });

    expect(result).toBe(true);
  });

  it("pauses when the clip is out of view", () => {
    const result = shouldPlayLandingVideo({
      isInView: false,
      prefersReducedMotion: false,
      hasSaveData: false,
    });

    expect(result).toBe(false);
  });

  it("never plays for reduced-motion visitors", () => {
    const result = shouldPlayLandingVideo({
      isInView: true,
      prefersReducedMotion: true,
      hasSaveData: false,
    });

    expect(result).toBe(false);
  });

  it("never plays under Save-Data", () => {
    const result = shouldPlayLandingVideo({
      isInView: true,
      prefersReducedMotion: false,
      hasSaveData: true,
    });

    expect(result).toBe(false);
  });
});

type ObserverCallback = (entries: { isIntersecting: boolean }[]) => void;

describe("useLandingVideoPlayback", () => {
  const setup = async ({
    isReducedMotion = false,
  }: {
    isReducedMotion?: boolean;
  } = {}) => {
    vi.resetModules();
    let cleanup: (() => void) | undefined;
    vi.doMock("react", () => ({
      useEffect: (effect: () => (() => void) | undefined) => {
        cleanup = effect();
      },
    }));
    let callback: ObserverCallback = vi.fn();
    const observe = vi.fn();
    const disconnect = vi.fn();
    class FakeObserver {
      constructor(handler: ObserverCallback) {
        callback = handler;
      }
      observe = observe;
      disconnect = disconnect;
    }
    vi.stubGlobal("window", {
      IntersectionObserver: FakeObserver,
      matchMedia: () => ({ matches: isReducedMotion }),
    });
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    vi.stubGlobal("navigator", {});
    const video = {
      play: vi.fn(() => Promise.resolve()),
      pause: vi.fn(),
    };
    const { useLandingVideoPlayback } = await import(
      "../use-landing-video-playback"
    );
    useLandingVideoPlayback({ current: video as unknown as HTMLVideoElement });
    return {
      video,
      observe,
      disconnect,
      intersect: (isIntersecting: boolean) => callback([{ isIntersecting }]),
      unmount: () => cleanup?.(),
    };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock("react");
  });

  it("observes the video on mount", async () => {
    const { observe, video } = await setup();

    expect(observe).toHaveBeenCalledWith(video);
  });

  it("plays on entering the viewport and pauses on leaving", async () => {
    const { video, intersect } = await setup();

    intersect(true);
    intersect(false);

    expect(video.play).toHaveBeenCalledTimes(1);
    expect(video.pause).toHaveBeenCalledTimes(1);
  });

  it("disconnects the observer on unmount", async () => {
    const { disconnect, unmount } = await setup();

    unmount();

    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("never plays under reduced motion", async () => {
    const { video, intersect } = await setup({ isReducedMotion: true });

    intersect(true);

    expect(video.play).not.toHaveBeenCalled();
    expect(video.pause).toHaveBeenCalled();
  });
});
