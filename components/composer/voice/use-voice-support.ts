"use client";

import { useSyncExternalStore } from "react";

function doNothing(): void {
  // The support check never changes while the page is open.
}
const subscribeToNothing = (): (() => void) => doNothing;

/** True when this browser can capture and stream the microphone. */
export const isVoiceDictationSupported = (): boolean =>
  typeof window !== "undefined" &&
  window.isSecureContext &&
  Boolean(navigator.mediaDevices?.getUserMedia) &&
  "AudioWorkletNode" in window;

/**
 * Whether dictation works here. The server render assumes yes, so the button
 * does not flash disabled for every visitor; the client snapshot is the truth.
 */
export const useIsVoiceDictationSupported = (): boolean =>
  useSyncExternalStore(
    subscribeToNothing,
    isVoiceDictationSupported,
    () => true
  );

/** A phone or tablet: no hover, a soft keyboard. The text is not focused after dictation. */
export const isTouchDevice = (): boolean =>
  typeof window !== "undefined" && window.matchMedia("(hover: none)").matches;
