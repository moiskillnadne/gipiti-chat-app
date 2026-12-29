import type { AnalyticsContext, AnalyticsSink } from "../types";

// Not `/events` or `/analytics`: ad-block lists match those.
const JOURNAL_URL = "/api/v1/journal";

const FLUSH_DELAY_MS = 1000;
const FLUSH_AT_EVENTS = 10;
// The endpoint's limits.
const MAX_BATCH_EVENTS = 20;
const MAX_BATCH_BYTES = 16 * 1024;

type JournalEntry = {
  id: string;
  name: string;
  props: object;
  context: AnalyticsContext;
  path: string | null;
  sessionId: string | null;
  occurredAt: number;
};

type PageLifecycle = {
  onPageHide: () => void;
  onPageShow: () => void;
  onDocumentHidden: () => void;
};

type FirstPartySinkDeps = {
  send: (body: string) => void;
  isEnabled: () => boolean;
  isDocumentHidden: () => boolean;
  subscribe: (lifecycle: PageLifecycle) => void;
  createId: () => string;
  now: () => number;
};

const byteLength = (text: string): number =>
  new TextEncoder().encode(text).length;

/**
 * Sends events to our own journal in small batches: after a second, at ten
 * events, and at once while the page is being left.
 */
export const createFirstPartySink = ({
  send,
  isEnabled,
  isDocumentHidden,
  subscribe,
  createId,
  now,
}: FirstPartySinkDeps): AnalyticsSink => {
  let buffer: JournalEntry[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let isLeaving = false;

  const toBody = (events: JournalEntry[]): string =>
    JSON.stringify({ sentAt: now(), events });

  const flush = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const pending = buffer;
    buffer = [];
    try {
      let start = 0;
      while (start < pending.length) {
        let end = Math.min(start + MAX_BATCH_EVENTS, pending.length);
        let body = toBody(pending.slice(start, end));
        while (byteLength(body) > MAX_BATCH_BYTES && end - start > 1) {
          end -= 1;
          body = toBody(pending.slice(start, end));
        }
        // A single event over the limit would only be refused.
        if (byteLength(body) <= MAX_BATCH_BYTES) {
          send(body);
        }
        start = end;
      }
    } catch {
      // Runs from a timer and from unload handlers: nothing may escape.
    }
  };

  const push = (entry: JournalEntry): void => {
    if (!isEnabled()) {
      return;
    }
    buffer.push(entry);
    if (isLeaving || isDocumentHidden() || buffer.length >= FLUSH_AT_EVENTS) {
      flush();
      return;
    }
    timer ??= setTimeout(flush, FLUSH_DELAY_MS);
  };

  subscribe({
    onPageHide: () => {
      isLeaving = true;
      flush();
    },
    onPageShow: () => {
      isLeaving = false;
    },
    onDocumentHidden: flush,
  });

  return {
    name: "first-party",
    track: ({ id, name, props, context, path, sessionId, occurredAt }) => {
      push({ id, name, props, context, path, sessionId, occurredAt });
    },
    page: ({ path, context, sessionId, viewId, occurredAt }) => {
      push({
        id: createId(),
        name: "page_viewed",
        props: viewId === undefined ? {} : { viewId },
        context,
        path,
        sessionId,
        occurredAt,
      });
    },
  };
};

const sendWithFetch = (body: string): void => {
  // A lost batch is acceptable, and reporting it would only add noise.
  fetch(JOURNAL_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {
    // Ignored, see above.
  });
};

/** `sendBeacon` survives the page; `fetch` is for when it refuses. */
export const sendToJournal = (body: string): void => {
  try {
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon?.(JOURNAL_URL, blob)) {
      return;
    }
  } catch {
    // Fall through to `fetch`.
  }
  sendWithFetch(body);
};

/** Automated browsers are not visitors; tests opt in with the debug hook. */
export const isJournalEnabled = (): boolean =>
  typeof window !== "undefined" &&
  (!navigator.webdriver || Array.isArray(window.__gipitiAnalytics));

export const createBrowserFirstPartySink = (): AnalyticsSink =>
  createFirstPartySink({
    send: sendToJournal,
    isEnabled: isJournalEnabled,
    isDocumentHidden: () => document.visibilityState === "hidden",
    subscribe: ({ onPageHide, onPageShow, onDocumentHidden }) => {
      if (typeof window === "undefined") {
        return;
      }
      window.addEventListener("pagehide", onPageHide);
      window.addEventListener("pageshow", onPageShow);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          onDocumentHidden();
        }
      });
    },
    createId: () => crypto.randomUUID(),
    now: () => Date.now(),
  });
