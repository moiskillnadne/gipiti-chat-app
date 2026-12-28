/**
 * Response headers for every page and API route (`next.config.ts`).
 *
 * The policy holds only directives that limit nothing the site does today:
 * there is no `script-src` or `form-action` (payments, analytics, sign-in
 * redirects) and no `X-Frame-Options`, which would stop Webvisor.
 */

/** Yandex Metrika's Webvisor replays a visit inside a frame; Vercel's toolbar. */
const FRAME_ANCESTORS = [
  "'self'",
  "https://metrika.yandex.ru",
  "https://*.metrika.yandex.ru",
  "https://metrika.yandex.com",
  "https://*.metrika.yandex.com",
  "https://webvisor.com",
  "https://*.webvisor.com",
  "https://vercel.com",
  "https://vercel.live",
];

const CONTENT_SECURITY_POLICY = [
  "object-src 'none'",
  "base-uri 'self'",
  `frame-ancestors ${FRAME_ANCESTORS.join(" ")}`,
].join("; ");

type ResponseHeader = { key: string; value: string };

type HeaderRule = { source: string; headers: ResponseHeader[] };

/**
 * The Blob read front hands on files of the store, which sends its own, stricter
 * policy; ours must not take its place.
 */
export const SECURITY_HEADER_RULES: HeaderRule[] = [
  {
    source: "/:path*",
    headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ],
  },
  {
    source: "/((?!api/v1/blob-front/).*)",
    headers: [
      { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
    ],
  },
];
