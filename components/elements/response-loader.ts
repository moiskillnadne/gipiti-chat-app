import type { ComponentType } from "react";

import { clientLog } from "@/lib/client-logger";
import type { ResponseProps } from "./response";

/**
 * The Markdown renderer (Streamdown with KaTeX, Shiki and Mermaid) is a large
 * chunk that an empty chat does not need. This is the one place that knows
 * whether it has arrived; it holds no import of its code.
 */
type ResponseRenderer = ComponentType<ResponseProps>;

type Listener = (renderer: ResponseRenderer) => void;

/** Waits between the retries of a failed download; the last one repeats. */
export const RESPONSE_RETRY_DELAYS_MS: readonly number[] = [1000, 4000, 15_000];

let loadedRenderer: ResponseRenderer | null = null;
let hasLoggedFailure = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryCount = 0;

/** The messages on screen that are waiting for the renderer. */
const listeners = new Set<Listener>();

export const getLoadedResponse = (): ResponseRenderer | null => loadedRenderer;

/** Downloads the renderer. A failed download is not cached: call it again. */
export const loadResponse = async (): Promise<ResponseRenderer> => {
  try {
    const { Response } = await import("./response");
    registerResponse(Response);

    return Response;
  } catch (error) {
    if (!hasLoggedFailure) {
      hasLoggedFailure = true;
      clientLog.error("Chat: the message renderer failed to download", {
        name: error instanceof Error ? error.name : "unknown",
      });
    }
    throw error;
  }
};

/** Starts the download ahead of the first message. A failure is left for later. */
export const preloadResponse = (): void => {
  loadResponse().catch(() => {
    // Logged; the message that needs it retries and shows its text meanwhile.
  });
};

const retryNow = (): void => {
  clearTimeout(retryTimer);
  retryTimer = undefined;
  loadResponse().catch(() => scheduleRetry());
};

const scheduleRetry = (): void => {
  if (loadedRenderer || listeners.size === 0 || retryTimer !== undefined) {
    return;
  }
  const lastIndex = RESPONSE_RETRY_DELAYS_MS.length - 1;
  const delay = RESPONSE_RETRY_DELAYS_MS[Math.min(retryCount, lastIndex)];
  retryCount += 1;
  retryTimer = setTimeout(retryNow, delay);
};

const stopRetries = (): void => {
  clearTimeout(retryTimer);
  retryTimer = undefined;
  retryCount = 0;
  globalThis.removeEventListener?.("online", retryNow);
};

/**
 * The renderer has arrived: by a download, or with the scripts of a page that
 * imports it itself (`with-response-renderer`).
 */
export const registerResponse = (renderer: ResponseRenderer): void => {
  const isFirst = loadedRenderer === null;
  loadedRenderer = renderer;
  if (!isFirst) {
    return;
  }
  stopRetries();
  // Not within this call: a page registers while it renders.
  queueMicrotask(() => {
    for (const listener of listeners) {
      listener(renderer);
    }
    listeners.clear();
  });
};

/**
 * Tells `listener` when the renderer is here, retrying the download while
 * anyone waits, and at once when the browser comes back online. Returns a
 * function that stops waiting.
 */
export const subscribeResponse = (listener: Listener): (() => void) => {
  if (loadedRenderer) {
    listener(loadedRenderer);
  } else {
    listeners.add(listener);
    globalThis.addEventListener?.("online", retryNow);
    scheduleRetry();
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopRetries();
    }
  };
};
