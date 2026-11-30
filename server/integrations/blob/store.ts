import { BlobNotFoundError, del, head, list, put } from "@vercel/blob";

import {
  buildPublicBlobUrl,
  readReadWriteToken,
} from "@/server/integrations/blob/blob-config";
import { BlobStoreError } from "@/server/integrations/blob/blob-store-error";

/**
 * Every call is bounded as a whole, retries included: the SDK retries a
 * failing call for many minutes by default, and a caller may be holding a
 * database transaction.
 */
const STORE_CALL_TIMEOUT_MS = 10_000;
const STORE_WRITE_TIMEOUT_MS = 30_000;
const LIST_PAGE_SIZE = 1000;
const FIND_PAGE_SIZE = 10;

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
 * The blob that was written to exactly `pathname`, or null. A blob written
 * under a random suffix has another URL and does not count: the URL is
 * compared with the one `pathname` gets, never `head().pathname`, which does
 * not carry the suffix.
 */
export const findBlobByPathname = (
  pathname: string
): Promise<StoredBlob | null> =>
  wrap("find", async () => {
    const expectedUrl = buildPublicBlobUrl(pathname);
    const { blobs } = await list({
      prefix: pathname,
      limit: FIND_PAGE_SIZE,
      ...callOptions(),
    });
    const found = blobs.find((blob) => blob.url === expectedUrl);
    if (!found) {
      return null;
    }

    try {
      const details = await head(found.url, callOptions());

      return {
        url: found.url,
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
