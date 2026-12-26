import "server-only";

import { createBoundedCache } from "@/server/modules/chat/image-fit-cache";

/** What a document gave: its text, or that it cannot be read for a while. */
export type DocumentTextReading =
  | { kind: "text"; text: string }
  | { kind: "unreadable"; expiresAt: number };

export type DocumentTextCache = {
  get: (url: string) => DocumentTextReading | undefined;
  rememberText: (url: string, text: string) => void;
  rememberUnreadable: (url: string) => void;
  clear: () => void;
};

const MAX_ENTRIES = 200;
const MAX_BYTES = 32 * 1024 * 1024;
/** A timeout or the heap limit can also come from a slow or busy instance. */
const UNREADABLE_TTL_MS = 10 * 60 * 1000;

/**
 * Per process, by URL. A stored blob is written once, so its text never goes
 * stale, and every turn reads the documents of the whole history again.
 * Only a URL that was downloaded may be stored, so a hit never gets around the
 * fetch policy.
 */
export const createDocumentTextCache = (): DocumentTextCache => {
  const cache = createBoundedCache<DocumentTextReading>(
    MAX_ENTRIES,
    MAX_BYTES,
    (reading) => (reading.kind === "text" ? reading.text.length * 2 : 0)
  );
  return {
    get: (url) => {
      const reading = cache.get(url);
      if (reading?.kind === "unreadable" && Date.now() >= reading.expiresAt) {
        return;
      }
      return reading;
    },
    rememberText: (url, text) => {
      cache.set(url, { kind: "text", text });
    },
    rememberUnreadable: (url) => {
      cache.set(url, {
        kind: "unreadable",
        expiresAt: Date.now() + UNREADABLE_TTL_MS,
      });
    },
    clear: () => {
      cache.clear();
    },
  };
};
