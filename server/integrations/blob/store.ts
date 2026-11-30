import { BlobNotFoundError, del, head, list, put } from "@vercel/blob";

import {
  buildPublicBlobUrl,
  readReadWriteToken,
} from "@/server/integrations/blob/blob-config";
import { BlobStoreError } from "@/server/integrations/blob/blob-store-error";

/**
 * Every call is bounded as a whole, retries included: the SDK retries a
 * failing call for many minutes by default, and a request has 60 seconds.
 * `completeUpload` makes at most: head 5 s + download 15 s + put 20 s + one
 * fallback head 5 s = 45 s.
 */
export const STORE_HEAD_TIMEOUT_MS = 5000;
export const STORE_WRITE_TIMEOUT_MS = 20_000;
const STORE_CALL_TIMEOUT_MS = 10_000;
const LIST_PAGE_SIZE = 1000;

export type StoredBlob = {
  url: string;
  pathname: string;
  sizeBytes: number;
  contentType: string;
};

const callOptions = (timeoutMs = STORE_CALL_TIMEOUT_MS) => ({
  token: readReadWriteToken(),
  abortSignal: AbortSignal.timeout(timeoutMs),
});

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
      const details = await head(url, callOptions(STORE_HEAD_TIMEOUT_MS));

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
    const written = await put(pathname, body, {
      access: "public",
      contentType,
      addRandomSuffix: false,
      ...callOptions(STORE_WRITE_TIMEOUT_MS),
    });

    return { url: written.url };
  });

/** Deletes every blob whose pathname starts with `prefix`. None is fine. */
export const deleteBlobsByPrefix = (prefix: string): Promise<number> =>
  wrap("delete by prefix", async () => {
    const { blobs } = await list({
      prefix,
      limit: LIST_PAGE_SIZE,
      ...callOptions(),
    });
    if (blobs.length === 0) {
      return 0;
    }
    await del(
      blobs.map((blob) => blob.url),
      callOptions()
    );

    return blobs.length;
  });

/** Deletes one blob by URL. A blob that is already gone is not an error. */
export const deleteBlobByUrl = (url: string): Promise<void> =>
  wrap("delete", async () => {
    await del(url, callOptions());
  });
