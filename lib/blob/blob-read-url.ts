/**
 * How the browser reads files of our Blob store for a visitor behind our
 * Russian proxy: `storeHost` is the store's public host, `frontUrl` the proxy
 * base (e.g. `https://gipiti.ru/_blob-read`) that nginx serves from it.
 */
export type BlobReadFront = {
  storeHost: string;
  frontUrl: string;
};

/**
 * The address to display or download `url` from. A URL of our store becomes
 * `<frontUrl><pathname><search><hash>` when a front is set; anything else
 * (relative paths, `data:`, `blob:`, other hosts, plain http, garbage) is
 * returned as is. Only for `src`/`href`/`fetch` at display time: a stored
 * value, a key or a value sent to the server keeps the original URL.
 */
export const toBlobReadUrl = (
  url: string,
  front: BlobReadFront | null
): string => {
  if (!front) {
    return url;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.host !== front.storeHost) {
      return url;
    }

    return `${front.frontUrl}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url;
  }
};
