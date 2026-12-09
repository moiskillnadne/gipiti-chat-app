import { readFrontUrl } from "@/server/http/front-url";
import { BlobStoreError } from "@/server/integrations/blob/blob-store-error";

const BLOB_TOKEN_PREFIX = "vercel_blob_rw_";
/** `vercel_blob_rw_<storeId>_<secret>`: the store id is the fourth segment. */
const BLOB_TOKEN_STORE_ID_INDEX = 3;
const DEFAULT_BLOB_API_URL = "https://blob.vercel-storage.com";
const BLOB_PUBLIC_HOST_SUFFIX = ".public.blob.vercel-storage.com";

/** Read at call time, so a test or a rotated variable is seen at once. */
export const readReadWriteToken = (): string => {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token?.startsWith(BLOB_TOKEN_PREFIX)) {
    throw new BlobStoreError("BLOB_READ_WRITE_TOKEN is missing or malformed");
  }

  return token;
};

/** Where a client sends the bytes; the SDK reads the same variable. */
export const getBlobApiUrl = (): string =>
  process.env.VERCEL_BLOB_API_URL || DEFAULT_BLOB_API_URL;

/**
 * The base URL our proxy forwards upload `PUT`s from (`BLOB_UPLOAD_FRONT_URL`,
 * e.g. `https://gipiti.ru/_blob-upload`), without a trailing slash, or null
 * when it is unset or invalid. Read at call time. An invalid value is logged
 * once, never printed, and treated as unset: the browser then goes to the
 * store, which is always a working answer.
 */
export const getUploadFrontUrl = (): string | null =>
  readFrontUrl(
    "BLOB_UPLOAD_FRONT_URL",
    "[BlobUpload]",
    "uploads go to the store directly"
  );

/**
 * The one definition of the public host of the app's own store, derived from
 * `BLOB_READ_WRITE_TOKEN` the way `@vercel/blob` reads the store id from it.
 * Undefined when the token is absent or has an unexpected shape (unit tests,
 * local dev without Blob).
 */
export const resolveOwnBlobHost = (): string | undefined => {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token?.startsWith(BLOB_TOKEN_PREFIX)) {
    return;
  }
  const storeId = token.split("_")[BLOB_TOKEN_STORE_ID_INDEX];

  return storeId
    ? `${storeId.toLowerCase()}${BLOB_PUBLIC_HOST_SUFFIX}`
    : undefined;
};

/** True for the public host of any Vercel Blob store. */
export const isPublicBlobHost = (hostname: string): boolean =>
  hostname.endsWith(BLOB_PUBLIC_HOST_SUFFIX) &&
  hostname.length > BLOB_PUBLIC_HOST_SUFFIX.length;

/**
 * The public URL a blob written to `pathname` gets. A blob written under a
 * random suffix has another URL, which is how a caller tells them apart.
 */
export const buildPublicBlobUrl = (pathname: string): string => {
  const host = resolveOwnBlobHost();
  if (!host) {
    throw new BlobStoreError("BLOB_READ_WRITE_TOKEN is missing or malformed");
  }

  return `https://${host}/${pathname}`;
};
