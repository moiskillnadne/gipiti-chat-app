// The rewrites that turn our own domain into a front of the Blob store: the
// Russian proxy forwards its upload and read paths here, and Vercel forwards
// them to the store. Kept apart from `next.config.ts` (and free of `@/`
// imports, which the config cannot resolve) so a unit test can exercise them.

const BLOB_TOKEN_PREFIX = "vercel_blob_rw_";
/** `vercel_blob_rw_<storeId>_<secret>`: the store id is the fourth segment. */
const BLOB_TOKEN_STORE_ID_INDEX = 3;
export const BLOB_PUBLIC_HOST_SUFFIX = ".public.blob.vercel-storage.com";
const BLOB_API_URL = "https://blob.vercel-storage.com";

/** Under `/api/v1/`, which the firewall bypass covers and `proxy.ts` skips. */
const BLOB_FRONT_PATH = "/api/v1/blob-front";

/** One segment of the pathname the app signs, as in the nginx location. */
const ID_SEGMENT = "[A-Za-z0-9-]+";
const NAME_SEGMENT = "[A-Za-z0-9._-]+";

type HeaderCondition = { type: "header"; key: string; value: string };

export type BlobFrontRewrite = {
  source: string;
  has: HeaderCondition[];
  destination: string;
};

/**
 * nginx sets this header; without it a request falls through to the v1 404. It
 * is not a secret. A plain link or a navigation cannot set a header, so a
 * stored HTML or SVG file cannot be opened on our origin, next to the session
 * cookie, and a browser that follows such a link never has its cookies sent on
 * to the store.
 */
const FRONT_HEADER_CONDITION: HeaderCondition[] = [
  { type: "header", key: "x-gipiti-front", value: "1" },
];

/**
 * The public host of the store a read-write token belongs to, derived the way
 * `@vercel/blob` reads the store id from it. Undefined when the token is absent
 * or has an unexpected shape.
 */
export const toBlobStoreHost = (
  token: string | undefined
): string | undefined => {
  if (!token?.startsWith(BLOB_TOKEN_PREFIX)) {
    return;
  }
  const storeId = token.split("_")[BLOB_TOKEN_STORE_ID_INDEX];

  return storeId
    ? `${storeId.toLowerCase()}${BLOB_PUBLIC_HOST_SUFFIX}`
    : undefined;
};

/**
 * The upload rule takes only the pathname shape the app signs
 * (`u/<user>/<upload>/<name>`). The read rule needs the store's host, so there
 * is none without a well-formed token.
 */
export const blobFrontRewrites = (
  token: string | undefined
): BlobFrontRewrite[] => {
  const upload: BlobFrontRewrite = {
    source: `${BLOB_FRONT_PATH}/upload/u/:userId(${ID_SEGMENT})/:uploadId(${ID_SEGMENT})/:fileName(${NAME_SEGMENT})`,
    has: FRONT_HEADER_CONDITION,
    destination: `${BLOB_API_URL}/u/:userId/:uploadId/:fileName`,
  };
  const storeHost = toBlobStoreHost(token);
  if (!storeHost) {
    return [upload];
  }

  return [
    upload,
    {
      source: `${BLOB_FRONT_PATH}/read/:path+`,
      has: FRONT_HEADER_CONDITION,
      destination: `https://${storeHost}/:path+`,
    },
  ];
};
