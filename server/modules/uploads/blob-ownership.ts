import { pathnameOfBlobUrl } from "@/server/modules/uploads/blob-urls";
import { buildNormalisedPathname } from "@/server/modules/uploads/upload-pathname";

/**
 * - `proven`: the file is the user's; only their own rows can still need it.
 * - `unproven`: nothing says whose it is (uploads from before `u/…`); it goes
 *   only when no row of ANY user refers to it.
 * - `foreign`: it is not the user's, or not in our store; never deleted.
 */
export type BlobOwnership = "proven" | "unproven" | "foreign";

export type BlobOwnershipInput = {
  url: string;
  userId: string;
  storeHost: string;
  /** The URL was read from a `ProjectFile` row of this user before it went. */
  isProjectFile: boolean;
  /** The users who have a `Document` row whose content is this URL. */
  documentUserIds: string[];
};

const UPLOAD_PATHNAME_PATTERN = /^u\/([^/]+)\/[^/]+\/(?:normalized\/)?[^/]+$/;

const parseUrl = (url: string): URL | null => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

/**
 * Whose the file is. A chat request accepts any URL of our store as an
 * attachment, so a message of the user is no proof.
 */
export const decideBlobOwnership = ({
  url,
  userId,
  storeHost,
  isProjectFile,
  documentUserIds,
}: BlobOwnershipInput): BlobOwnership => {
  const parsed = parseUrl(url);
  if (parsed?.protocol !== "https:" || parsed.host !== storeHost) {
    return "foreign";
  }

  const pathname = parsed.pathname.slice(1);
  if (pathname.startsWith("u/")) {
    return UPLOAD_PATHNAME_PATTERN.exec(pathname)?.[1] === userId
      ? "proven"
      : "foreign";
  }

  if (documentUserIds.some((ownerId) => ownerId !== userId)) {
    return "foreign";
  }

  return documentUserIds.length > 0 || isProjectFile ? "proven" : "unproven";
};

/**
 * Every blob that goes with this URL: an upload also has (or had) a signed
 * original and a UTF-8 copy under `normalized/`; other files are alone.
 */
export const listDeletionTargets = (url: string): string[] => {
  const pathname = pathnameOfBlobUrl(url);
  if (!UPLOAD_PATHNAME_PATTERN.test(pathname)) {
    return [url];
  }

  const original = pathname.replace("/normalized/", "/");
  const origin = new URL(url).origin;

  return [original, buildNormalisedPathname(original)].map(
    (target) => `${origin}/${target}`
  );
};
