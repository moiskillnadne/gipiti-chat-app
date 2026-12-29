// `cubot` is a phone maker, not a bot. Browsers named after a search engine
// (YaBrowser, YaSearchBrowser) must not match.
const BOT_PATTERN =
  /(?<!cu)bot\b|crawl|spider|slurp|headless|lighthouse|pagespeed|facebookexternalhit|mediapartners|yandex(?:metrika|accessibility|webmaster|images)|curl\/|wget\/|python-requests|python-urllib|go-http-client|okhttp|axios\/|node-fetch|undici/i;

/** An obvious bot or script. No user agent at all counts as one. */
export const isBotUserAgent = (userAgent: string | null): boolean =>
  !userAgent || BOT_PATTERN.test(userAgent);
