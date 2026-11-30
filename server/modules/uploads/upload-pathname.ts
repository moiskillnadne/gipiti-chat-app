/** The store refuses a pathname longer than this; ours stay far below it. */
export const MAX_PATHNAME_LENGTH = 950;

const MAX_BASE_LENGTH = 100;
const MAX_EXTENSION_LENGTH = 10;
const FALLBACK_BASE = "file";
const NORMALISED_FOLDER = "normalized";

const EXTENSION_PATTERN = new RegExp(
  `\\.([A-Za-z0-9]{1,${MAX_EXTENSION_LENGTH}})$`
);
const UNSAFE_RUN_PATTERN = /[^A-Za-z0-9._-]+/g;
const EDGE_PATTERN = /^[._-]+|[._-]+$/g;

/**
 * A file name that is safe in a store pathname: ASCII letters, digits, `.`,
 * `_` and `-` only, never empty, no path separators, at most about 110
 * characters. The name the user sees is stored separately, so a name with no
 * ASCII in it (a Cyrillic one) ends up as `file` plus its extension. A name
 * with no extension gets `fallbackExtension` (that of its resolved type).
 */
export const toSafeFileName = (
  filename: string,
  fallbackExtension = ""
): string => {
  const extensionMatch = EXTENSION_PATTERN.exec(filename);
  const extension = extensionMatch
    ? `.${extensionMatch[1].toLowerCase()}`
    : fallbackExtension;
  const rawBase = extensionMatch
    ? filename.slice(0, extensionMatch.index)
    : filename;
  const base = rawBase
    .replace(UNSAFE_RUN_PATTERN, "_")
    .replace(EDGE_PATTERN, "")
    .slice(0, MAX_BASE_LENGTH)
    .replace(EDGE_PATTERN, "");

  return `${base || FALLBACK_BASE}${extension}`;
};

/** The folder that holds everything stored for one upload. */
export const buildUploadFolder = ({
  userId,
  uploadId,
}: {
  userId: string;
  uploadId: string;
}): string => `u/${userId}/${uploadId}/`;

/** The pathname the client's token is signed for. */
export const buildUploadPathname = ({
  userId,
  uploadId,
  filename,
  fallbackExtension,
}: {
  userId: string;
  uploadId: string;
  filename: string;
  fallbackExtension?: string;
}): string =>
  `${buildUploadFolder({ userId, uploadId })}${toSafeFileName(filename, fallbackExtension)}`;

/** Where the UTF-8 copy of a text file goes: a new pathname, never the old one. */
export const buildNormalisedPathname = (pathname: string): string => {
  const lastSlash = pathname.lastIndexOf("/");

  return `${pathname.slice(0, lastSlash + 1)}${NORMALISED_FOLDER}/${pathname.slice(lastSlash + 1)}`;
};
