import type { BlobReadFront } from "@/lib/blob/blob-read-url";
import { isFromTrustedProxy } from "@/server/http/client-ip";
import { readFrontUrl } from "@/server/http/front-url";
import { resolveOwnBlobHost } from "@/server/integrations/blob/blob-config";

/**
 * Where the browser should read our store's files from, for a request that
 * came through our own proxy: the store's host and `BLOB_READ_FRONT_URL`
 * (production: `https://gipiti.ru/_blob-read`). Null for any other request,
 * with the variable unset or invalid, or without a store token; the browser
 * then reads from the store directly, which is always a working answer.
 */
export const getBlobReadFront = (headers: Headers): BlobReadFront | null => {
  if (!isFromTrustedProxy(headers)) {
    return null;
  }

  const frontUrl = readFrontUrl(
    "BLOB_READ_FRONT_URL",
    "[BlobRead]",
    "files are read from the store directly"
  );
  const storeHost = resolveOwnBlobHost();
  if (!(frontUrl && storeHost)) {
    return null;
  }

  return { storeHost, frontUrl };
};
