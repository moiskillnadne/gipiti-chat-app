import { BlobNotFoundError, del, head, put } from "@vercel/blob";

import {
  buildPublicBlobUrl,
  readReadWriteToken,
} from "@/server/integrations/blob/blob-config";
import { BlobStoreError } from "@/server/integrations/blob/blob-store-error";
import { withBlobTimeLimit } from "@/server/integrations/blob/blob-time-limit";

/**
 * Every call is bounded as a whole, retries included: the SDK retries a
 * failing call for many minutes by default, and a request has 60 seconds.
 * `completeUpload` makes at most: head 5 s + download 15 s + put 20 s + one
 * fallback head 5 s = 45 s.
 */
export const STORE_HEAD_TIMEOUT_MS = 5000;
export const STORE_WRITE_TIMEOUT_MS = 20_000;
const STORE_CALL_TIMEOUT_MS = 10_000;

export type StoredBlob = {
  url: string;
  pathname: string;
  sizeBytes: number;
  contentType: string;
};

type CallOptions = { token: string; abortSignal: AbortSignal };

const callStore = <T>(
  run: (options: CallOptions) => Promise<T>,
  timeoutMs = STORE_CALL_TIMEOUT_MS
): Promise<T> => {
  const token = readReadWriteToken();

  return withBlobTimeLimit(timeoutMs, (abortSignal) =>
    run({ token, abortSignal })
  );
};

const wrap = async <T>(action: string, run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    if (error instanceof BlobStoreError) {
      throw error;
    }
    throw new BlobStoreError(`Blob store: ${action} failed`, { cause: error });
  }
};

/**
 * The blob that was written to exactly `pathname`, or null, with one `head`
 * of the public URL that pathname gets. A blob written under a random suffix
 * has another URL, so it is simply not found; `head().pathname` is never
 * used, because it does not carry the suffix.
 */
export const headBlobByPathname = (
  pathname: string
): Promise<StoredBlob | null> =>
  wrap("head", async () => {
    const url = buildPublicBlobUrl(pathname);

    try {
      const details = await callStore(
        (options) => head(url, options),
        STORE_HEAD_TIMEOUT_MS
      );

      return {
        url,
        pathname,
        sizeBytes: details.size,
        contentType: details.contentType,
      };
    } catch (error) {
      if (error instanceof BlobNotFoundError) {
        return null;
      }
      throw error;
    }
  });

/** Writes bytes the server made itself. The pathname must be new. */
export const putBlob = ({
  pathname,
  body,
  contentType,
}: {
  pathname: string;
  body: Buffer;
  contentType: string;
}): Promise<{ url: string }> =>
  wrap("put", async () => {
    const written = await callStore(
      (options) =>
        put(pathname, body, {
          access: "public",
          contentType,
          addRandomSuffix: false,
          ...options,
        }),
      STORE_WRITE_TIMEOUT_MS
    );

    return { url: written.url };
  });

/** The store takes this many URLs in one delete call. */
export const DELETE_URLS_CHUNK_SIZE = 100;

/**
 * Deletes blobs by URL, `DELETE_URLS_CHUNK_SIZE` at a time. A URL with no
 * blob behind it is not an error. Each chunk is one call of at most 10 s.
 */
export const deleteBlobsByUrls = (urls: string[]): Promise<void> =>
  wrap("delete", async () => {
    for (let start = 0; start < urls.length; start += DELETE_URLS_CHUNK_SIZE) {
      const chunk = urls.slice(start, start + DELETE_URLS_CHUNK_SIZE);
      await callStore((options) => del(chunk, options));
    }
  });

/** Deletes one blob by URL. A blob that is already gone is not an error. */
export const deleteBlobByUrl = (url: string): Promise<void> =>
  wrap("delete", async () => {
    await callStore((options) => del(url, options));
  });
