/**
 * URL rules of the blog body. The article comes from an external author, so
 * everything is refused unless it resolves to an allowed prefix (fail closed).
 * The resolution is the one of `harden-react-markdown`, which Streamdown used:
 * relative addresses are resolved against the site and returned relative.
 */
const DEFAULT_ORIGIN = "https://gipiti.ru";

export const ALLOWED_IMAGE_PREFIXES = ["/", "https://gipiti.ru/"];
const ALLOWED_LINK_PREFIXES = ["/", "mailto:"];
const WRITTEN_HTTPS = /^https:\/\//i;

const parseUrl = (url: string): URL | null => {
  try {
    return new URL(url);
  } catch {
    try {
      return new URL(url, DEFAULT_ORIGIN);
    } catch {
      return null;
    }
  }
};

/** The address to render, or `null` when the Markdown may not point there. */
export const resolveAllowedUrl = (
  url: unknown,
  allowedPrefixes: string[]
): string | null => {
  if (typeof url !== "string" || url === "") {
    return null;
  }

  const parsedUrl = parseUrl(url);

  if (!parsedUrl) {
    return null;
  }

  const isAllowed = allowedPrefixes.some((prefix) => {
    const parsedPrefix = parseUrl(prefix);

    return (
      parsedPrefix !== null &&
      parsedPrefix.origin === parsedUrl.origin &&
      parsedUrl.href.startsWith(parsedPrefix.href)
    );
  });

  // `/..//host` stays on this origin, but its path alone reads as `//host`.
  if (!isAllowed || parsedUrl.pathname.startsWith("//")) {
    return null;
  }

  return url.startsWith("/")
    ? `${parsedUrl.pathname}${parsedUrl.search}${parsedUrl.hash}`
    : parsedUrl.href;
};

/**
 * Where a link may lead: any site written with `https://`, this one, or a mail
 * address. A protocol-relative `//host` is refused like any other scheme.
 */
export const resolveAllowedLink = (url: unknown): string | null => {
  if (typeof url === "string" && WRITTEN_HTTPS.test(url)) {
    return parseUrl(url)?.href ?? null;
  }

  return resolveAllowedUrl(url, ALLOWED_LINK_PREFIXES);
};
