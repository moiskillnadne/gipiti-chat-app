import type { ComponentType } from "react";

import type { ResponseProps } from "./response";

/**
 * The Markdown renderer (Streamdown with KaTeX, Shiki and Mermaid) is a large
 * chunk that an empty chat does not need. This is the one place that knows
 * whether it has arrived; it holds no import of its code.
 */
type ResponseRenderer = ComponentType<ResponseProps>;

/** Waits between the retries of a failed download. */
export const RESPONSE_RETRY_DELAYS_MS: readonly number[] = [1000, 4000, 15_000];

let loadedRenderer: ResponseRenderer | null = null;

export const getLoadedResponse = (): ResponseRenderer | null => loadedRenderer;

/** For a page that imports the renderer itself (`with-response-renderer`). */
export const registerResponse = (renderer: ResponseRenderer): void => {
  loadedRenderer = renderer;
};

/** Downloads the renderer. A failed download is not cached: call it again. */
export const loadResponse = async (): Promise<ResponseRenderer> => {
  const { Response } = await import("./response");
  registerResponse(Response);

  return Response;
};

/** Starts the download ahead of the first message. A failure is left for later. */
export const preloadResponse = (): void => {
  loadResponse().catch(() => {
    // The message that needs it retries and shows its text meanwhile.
  });
};

/**
 * Tries to download the renderer after each delay, and again when the browser
 * comes back online. Returns a function that stops the retries.
 */
export const retryLoadResponse = (
  onLoaded: (renderer: ResponseRenderer) => void
): (() => void) => {
  let isStopped = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const scheduleNext = (): void => {
    const delay = RESPONSE_RETRY_DELAYS_MS[attempt];
    if (isStopped || delay === undefined) {
      return;
    }
    attempt += 1;
    timer = setTimeout(tryLoad, delay);
  };

  const tryLoad = (): void => {
    clearTimeout(timer);
    loadResponse().then(
      (renderer) => {
        if (!isStopped) {
          onLoaded(renderer);
        }
      },
      () => scheduleNext()
    );
  };

  scheduleNext();
  globalThis.addEventListener?.("online", tryLoad);

  return () => {
    isStopped = true;
    clearTimeout(timer);
    globalThis.removeEventListener?.("online", tryLoad);
  };
};
