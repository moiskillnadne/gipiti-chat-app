import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";

import {
  getBlobApiUrl,
  readReadWriteToken,
} from "@/server/integrations/blob/blob-config";

/**
 * The protocol version the store is spoken to in. The SDK keeps it private
 * (it is 7 in @vercel/blob 0.24); without the header the store serves the
 * blob as a download. The server hands it to the client with the rest of the
 * request, so a change needs no app release.
 */
const BLOB_API_VERSION = "7";

export type ClientUploadRequest = {
  method: "PUT";
  url: string;
  headers: Record<string, string>;
  /** The store's own URL, present only when `url` goes through a front. */
  fallbackUrl?: string;
};

export type SignClientUploadInput = {
  pathname: string;
  mediaType: string;
  maxSizeBytes: number;
  validUntil: Date;
  /**
   * Where the client sends the `PUT` instead of the store's own URL (our
   * proxy's upload front). The token and headers do not depend on it.
   */
  baseUrl?: string;
};

/**
 * Signs a token that lets one `PUT` write `pathname` with this media type, no
 * larger than `maxSizeBytes`, until `validUntil`, and returns the request the
 * client has to make. The pathname is written once: a second `PUT` is refused.
 * `validUntil` is always passed, because the signer's own default is 30
 * seconds. `baseUrl` replaces only what precedes the pathname in the returned
 * `url`; the store's own URL is then returned as `fallbackUrl`, which takes the
 * same token and headers.
 */
export const signClientUpload = async ({
  pathname,
  mediaType,
  maxSizeBytes,
  validUntil,
  baseUrl,
}: SignClientUploadInput): Promise<ClientUploadRequest> => {
  const clientToken = await generateClientTokenFromReadWriteToken({
    token: readReadWriteToken(),
    pathname,
    addRandomSuffix: false,
    allowedContentTypes: [mediaType],
    maximumSizeInBytes: maxSizeBytes,
    validUntil: validUntil.getTime(),
  });

  const storeUrl = `${getBlobApiUrl()}/${pathname}`;

  return {
    method: "PUT",
    url: baseUrl ? `${baseUrl}/${pathname}` : storeUrl,
    ...(baseUrl ? { fallbackUrl: storeUrl } : {}),
    headers: {
      authorization: `Bearer ${clientToken}`,
      "x-api-version": BLOB_API_VERSION,
      "x-content-type": mediaType,
    },
  };
};
