import type { ImageFacts, NoteReason } from "./fit-image-bytes";

export type FittedImage = {
  kind: "fitted";
  bytes: Uint8Array;
  mediaType: "image/jpeg" | "image/png";
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  sourceBytes: number;
  sha: string;
};

/** The product of fitting an image: the new bytes, or why there are none. */
export type FitOutput =
  | FittedImage
  | { kind: "note"; reason: "unfittable" | "undecodable" };

/** What is decided about an image for one set of limits. */
export type FitVerdict =
  | { kind: "fits" }
  | FittedImage
  | { kind: "note"; reason: NoteReason };

/**
 * What is known about the bytes behind a URL, whatever the limits are:
 * their header, or that they cannot be read, or that the URL is not ours.
 */
export type SourceEntry =
  | { kind: "facts"; facts: ImageFacts }
  | { kind: "undecodable" }
  | { kind: "passthrough" };

export type BoundedCache<Value> = {
  get: (key: string) => Value | undefined;
  set: (key: string, value: Value) => void;
  clear: () => void;
  size: () => number;
};

export const MAX_OUTPUT_ENTRIES = 500;

export const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** Facts are tiny, so they are bounded by their count only. */
export const MAX_SOURCE_ENTRIES = 2000;

/**
 * A bounded per-process cache. A Blob pathname is written once, so the bytes
 * behind a URL never change and a verdict never goes stale. Map insertion
 * order is the eviction order (oldest first); a hit re-inserts the entry.
 */
export const createBoundedCache = <Value>(
  maxEntries: number,
  maxBytes: number,
  sizeOf: (value: Value) => number
): BoundedCache<Value> => {
  const entries = new Map<string, Value>();
  let totalBytes = 0;

  const remove = (key: string): void => {
    if (entries.has(key)) {
      totalBytes -= sizeOf(entries.get(key) as Value);
      entries.delete(key);
    }
  };

  return {
    get: (key) => {
      if (!entries.has(key)) {
        return;
      }
      const value = entries.get(key) as Value;
      entries.delete(key);
      entries.set(key, value);
      return value;
    },
    set: (key, value) => {
      remove(key);
      entries.set(key, value);
      totalBytes += sizeOf(value);
      for (const oldestKey of entries.keys()) {
        if (entries.size <= maxEntries && totalBytes <= maxBytes) {
          return;
        }
        if (oldestKey === key) {
          return;
        }
        remove(oldestKey);
      }
    },
    clear: () => {
      entries.clear();
      totalBytes = 0;
    },
    size: () => entries.size,
  };
};

export const outputBytes = (output: FitOutput): number =>
  output.kind === "fitted" ? output.bytes.byteLength : 0;

export const sourceCache: BoundedCache<SourceEntry> = createBoundedCache(
  MAX_SOURCE_ENTRIES,
  Number.POSITIVE_INFINITY,
  () => 0
);

export const outputCache: BoundedCache<FitOutput> = createBoundedCache(
  MAX_OUTPUT_ENTRIES,
  MAX_OUTPUT_BYTES,
  outputBytes
);

const runningWork = new Map<string, Promise<unknown>>();

/**
 * Work in progress, shared by the whole process: a second turn that asks for
 * the same key waits for the promise already running instead of downloading
 * and decoding again. The entry goes away when the work settles.
 */
export const shareWork = <Result>(
  key: string,
  start: () => Promise<Result>
): Promise<Result> => {
  const running = runningWork.get(key);
  if (running) {
    return running as Promise<Result>;
  }
  const work = start().finally(() => {
    runningWork.delete(key);
  });
  runningWork.set(key, work);
  return work;
};

export const resetImageFitCache = (): void => {
  sourceCache.clear();
  outputCache.clear();
  runningWork.clear();
};
