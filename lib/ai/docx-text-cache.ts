import "server-only";

import { createBoundedCache } from "@/server/modules/chat/image-fit-cache";

/** What a document gave: its text, or that it cannot be read for a while. */
export type DocxReading =
  | { kind: "text"; text: string }
  | { kind: "unreadable"; expiresAt: number };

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
const docxTextCache = createBoundedCache<DocxReading>(
  MAX_ENTRIES,
  MAX_BYTES,
  (reading) => (reading.kind === "text" ? reading.text.length * 2 : 0)
);

export const getDocxReading = (url: string): DocxReading | undefined => {
  const reading = docxTextCache.get(url);
  if (reading?.kind === "unreadable" && Date.now() >= reading.expiresAt) {
    return;
  }
  return reading;
};

export const rememberDocxText = (url: string, text: string): void => {
  docxTextCache.set(url, { kind: "text", text });
};

export const rememberUnreadableDocx = (url: string): void => {
  docxTextCache.set(url, {
    kind: "unreadable",
    expiresAt: Date.now() + UNREADABLE_TTL_MS,
  });
};

export const resetDocxTextCache = (): void => {
  docxTextCache.clear();
};
