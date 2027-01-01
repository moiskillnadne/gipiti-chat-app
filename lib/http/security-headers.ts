import {
  SIGN_IN_PAGE_CONTENT_SECURITY_POLICY,
  SIGN_IN_PAGE_PATH,
} from "../app-links/sign-in-page-policy";

/**
 * Response headers for every page and API route (`next.config.ts`).
 *
 * The policy holds only directives that limit nothing the site does today:
 * there is no `script-src` or `form-action` (payments, analytics, sign-in
 * redirects) and no `X-Frame-Options`, which would stop Webvisor.
 */

/**
 * Yandex Metrika's Webvisor replays a visit inside a frame. Its addresses, as
 * listed in Metrika's help on installing the counter with a CSP.
 */
const YANDEX_HOSTS = [
  ...["by", "com", "com.tr", "kz", "ru"].flatMap((zone) => [
    `analytics.yandex.${zone}`,
    `metr.yandex.${zone}`,
    `metrica.yandex.${zone}`,
    `metrika.yandex.${zone}`,
  ]),
  "metrika.yandex.uz",
  "metrica.yandex",
  "metrika.yandex",
  "metrica.ya.ru",
  "metrika.ya.ru",
];

const FRAME_ANCESTORS = [
  "'self'",
  ...YANDEX_HOSTS.map((host) => `https://${host}`),
  "https://*.metrika.yandex.ru",
  "https://*.metrika.yandex.com",
  "https://webvisor.com",
  "https://*.webvisor.com",
  // Vercel's toolbar.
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
  // The addresses of these hold one-time codes. A later rule wins, and the
  // first one would otherwise replace what the routes themselves set.
  {
    source: SIGN_IN_PAGE_PATH,
    headers: [
      { key: "Referrer-Policy", value: "no-referrer" },
      {
        key: "Content-Security-Policy",
        value: SIGN_IN_PAGE_CONTENT_SECURITY_POLICY,
      },
    ],
  },
  {
    source: "/api/sign-in/:provider/:step(start|callback)",
    headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
  },
  {
    source: "/api/integrations/callback",
    headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
  },
];
