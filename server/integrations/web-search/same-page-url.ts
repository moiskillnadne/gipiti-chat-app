import { stripTrackingParams } from "./strip-tracking-params";
import { withoutWww } from "./without-www";

const PERCENT_ESCAPE = /%[0-9a-f]{2}/gi;
const TRAILING_SLASHES = /\/+$/;

/** A fragment that names a page of its own, on a site routed by it. */
const HASH_ROUTE = /^#[/!]/;

/**
 * Percent-encoding read back, except where it changes the address's meaning.
 * The escapes that stay are compared whatever their letter case.
 */
const decodeAddressPart = (part: string): string => {
  let decoded = part;
  try {
    decoded = decodeURI(part);
  } catch {
    // Not UTF-8: every escape stays.
  }

  return decoded.replace(PERCENT_ESCAPE, (escaped) => escaped.toUpperCase());
};

/**
 * What tells one page from another: host (in punycode, without `www.`), port,
 * path without a trailing slash, query without tracking parameters, and the
 * fragment of a hash route. The scheme and any other fragment do not.
 */
const toPageKey = (address: string): string | null => {
  try {
    const { protocol, hostname, port, pathname, search, hash } = new URL(
      stripTrackingParams(address)
    );
    if (protocol !== "http:" && protocol !== "https:") {
      return null;
    }
    const host = withoutWww(hostname);
    const path = decodeAddressPart(pathname).replace(TRAILING_SLASHES, "");
    const route = HASH_ROUTE.test(hash) ? decodeAddressPart(hash) : "";

    return `${host}:${port}${path}${decodeAddressPart(search)}${route}`;
  } catch {
    return null;
  }
};

export const isSamePageUrl = (requested: string, found: string): boolean => {
  const key = toPageKey(requested);

  return key !== null && key === toPageKey(found);
};
