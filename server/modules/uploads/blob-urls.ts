/** A longer URL is not ours, and would not fit the queue's unique index. */
export const MAX_BLOB_URL_LENGTH = 2000;

/** A URL ends at whitespace, a control character, a quote or other markup. */
const URL_END = /[\s\p{Cc}"'<>\\`{}|^]/u;
const CONTROL_CHARACTER = /\p{Cc}/u;
/** What the store appends to a name: `name-<random>.ext`. */
const RANDOM_SUFFIX = /-([A-Za-z0-9]{20,})(?:\.[^/]*)?$/;
const TRAILING_PUNCTUATION = /[.,;:!?*_~]/;
const QUERY_OR_FRAGMENT = /[?#]/;
const UPLOAD_FOLDER_PATTERN = /^u\/[^/]+\/[^/]+\//;

/** The number of `character` in `text`. */
const countOf = (text: string, character: string): number =>
  text.split(character).length - 1;

/**
 * Drops what belongs to the sentence or the markdown around a URL: trailing
 * punctuation and a `)` or `]` that was never opened inside it. One pass from
 * the end with running counts, so a long tail costs no more than its length.
 */
export const trimUrlTail = (url: string): string => {
  let strayRound = countOf(url, ")") - countOf(url, "(");
  let straySquare = countOf(url, "]") - countOf(url, "[");
  let end = url.length;
  for (; end > 0; end -= 1) {
    const last = url[end - 1];
    if (last === ")" && strayRound > 0) {
      strayRound -= 1;
    } else if (last === "]" && straySquare > 0) {
      straySquare -= 1;
    } else if (!TRAILING_PUNCTUATION.test(last)) {
      break;
    }
  }

  return url.slice(0, end);
};

/** Every string inside a JSON value, at any depth. */
export const collectStrings = (value: unknown): string[] => {
  if (typeof value === "string") {
    return [value];
  }
  if (typeof value !== "object" || value === null) {
    return [];
  }

  return Object.values(value).flatMap(collectStrings);
};

/**
 * The raw text of every URL that starts with `prefix` in `text`, cut at the
 * first character that cannot be part of a URL.
 */
export const findRawUrls = (text: string, prefix: string): string[] =>
  text
    .split(prefix)
    .slice(1)
    .map((tail) => `${prefix}${tail.split(URL_END, 1)[0]}`);

const withoutQuery = (url: string): string =>
  url.split(QUERY_OR_FRAGMENT, 1)[0];

/**
 * The files of our own store named anywhere in these values: message parts
 * and attachments, tool outputs, media cards, markdown links, plain text. The
 * walk is by value, not by part type, so a new part type is covered. A query
 * or a fragment (`?download=1`) is dropped.
 */
export const extractOwnBlobUrls = (
  values: unknown,
  storeHost: string
): string[] => {
  const prefix = `https://${storeHost}/`;
  const urls = collectStrings(values)
    .flatMap((text) => findRawUrls(text, prefix))
    .map(withoutQuery)
    .filter((url) => url.length <= MAX_BLOB_URL_LENGTH)
    .map(trimUrlTail)
    .filter((url) => url.length > prefix.length);

  return [...new Set(urls)];
};

export const decodePathname = (pathname: string): string => {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
};

/** The pathname of a blob URL as it is written in it, without the slash. */
export const pathnameOfBlobUrl = (url: string): string =>
  new URL(url).pathname.slice(1);

/**
 * What one file is known by. Everything stored for one upload (the original
 * and its `normalized/` copy) goes by the upload's folder.
 */
export const toReferenceKey = (pathname: string): string =>
  UPLOAD_FOLDER_PATTERN.exec(pathname)?.[0] ?? pathname;

/**
 * One spelling of a blob URL, however its escapes were written (`%d0` for
 * `%D0`, an escaped letter): decoded and encoded again. Null for what must
 * never be queued: not a URL, a malformed escape, a control character, or too
 * long.
 */
export const toCanonicalBlobUrl = (url: string): string | null => {
  try {
    const parsed = new URL(url);
    const pathname = decodeURIComponent(parsed.pathname);
    if (CONTROL_CHARACTER.test(pathname)) {
      return null;
    }
    const encoded = encodeURI(pathname)
      .replaceAll("#", "%23")
      .replaceAll("?", "%3F");
    const canonical = new URL(`${parsed.origin}${encoded}`).href;

    return canonical.length > MAX_BLOB_URL_LENGTH ? null : canonical;
  } catch {
    return null;
  }
};

/**
 * The strings whose presence anywhere means the file is still referred to:
 * the upload's id, else the random suffix of the name. Both survive every
 * spelling of a link, a percent-encoded one (`/_next/image?url=…`) too. A file with neither is searched by its pathname
 * when its owner is proven; with no proven owner there is no safe needle, and
 * the empty list means the file is kept.
 */
export const toReferenceNeedles = (
  url: string,
  { isOwnerProven }: { isOwnerProven: boolean }
): string[] => {
  const key = toReferenceKey(pathnameOfBlobUrl(url));
  if (key.endsWith("/")) {
    // `u/<user>/<upload>/`: the upload id.
    return [key.split("/")[2]];
  }
  const suffix = RANDOM_SUFFIX.exec(key)?.[1];
  if (suffix) {
    return [suffix];
  }

  return isOwnerProven ? [...new Set([key, decodePathname(key)])] : [];
};
