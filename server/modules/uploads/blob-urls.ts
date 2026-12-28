/** A URL ends at whitespace, a quote, an angle bracket or other markup. */
const URL_END = /[\s"'<>\\`{}|^]/;
const TRAILING_PUNCTUATION = /[.,;:!?*_~\]]$/;
const QUERY_OR_FRAGMENT = /[?#]/;
const UPLOAD_FOLDER_PATTERN = /^u\/[^/]+\/[^/]+\//;

/** The number of `character` in `text`. */
const countOf = (text: string, character: string): number =>
  text.split(character).length - 1;

/**
 * Drops what belongs to the sentence or the markdown around a URL: trailing
 * punctuation and a `)` or `]` that was never opened inside it.
 */
const trimUrlTail = (url: string): string => {
  const isStrayBracket =
    (url.endsWith(")") && countOf(url, ")") > countOf(url, "(")) ||
    (url.endsWith("]") && countOf(url, "]") > countOf(url, "["));
  const isPunctuation =
    !url.endsWith("]") && TRAILING_PUNCTUATION.test(url.slice(-1));

  return isStrayBracket || isPunctuation ? trimUrlTail(url.slice(0, -1)) : url;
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
    .map((url) => trimUrlTail(withoutQuery(url)))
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
 * The strings whose presence anywhere means the file is still referred to: a
 * pathname, not a URL, so that a link through our read front or with a query
 * counts too, in the written and the decoded form.
 */
export const toReferenceNeedles = (url: string): string[] => {
  const key = toReferenceKey(pathnameOfBlobUrl(url));

  return [...new Set([key, decodePathname(key)])];
};
