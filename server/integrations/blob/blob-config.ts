import { BlobStoreError } from "@/server/integrations/blob/blob-store-error";

const BLOB_TOKEN_PREFIX = "vercel_blob_rw_";
/** `vercel_blob_rw_<storeId>_<secret>`: the store id is the fourth segment. */
const BLOB_TOKEN_STORE_ID_INDEX = 3;
const DEFAULT_BLOB_API_URL = "https://blob.vercel-storage.com";
const PUBLIC_HOST_SUFFIX = ".public.blob.vercel-storage.com";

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
 * The public URL a blob written to `pathname` gets. A blob written under a
 * random suffix has another URL, which is how a caller tells them apart.
 */
export const buildPublicBlobUrl = (pathname: string): string => {
  const storeId = readReadWriteToken().split("_")[BLOB_TOKEN_STORE_ID_INDEX];
  if (!storeId) {
    throw new BlobStoreError("BLOB_READ_WRITE_TOKEN has no store id");
  }

  return `https://${storeId.toLowerCase()}${PUBLIC_HOST_SUFFIX}/${pathname}`;
};
