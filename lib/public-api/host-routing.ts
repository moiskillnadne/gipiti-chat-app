// The routing rules of the public API's own host. Kept apart from
// `next.config.ts` (and free of `@/` imports, which the config cannot
// resolve) so a unit test can exercise them.

/** The host clients put in their base URL. The rules are inert until DNS points here. */
export const PUBLIC_API_HOST = "api.gipiti.ru";

/** Where every other path on the API host goes. */
export const MAIN_SITE_URL = "https://gipiti.ru";

type HostCondition = { type: "host"; value: string };

export type HostRewrite = {
  source: string;
  has: HostCondition[];
  destination: string;
};

export type HostRedirect = HostRewrite & { permanent: boolean };

const PUBLIC_API_HOST_CONDITION: HostCondition[] = [
  { type: "host", value: PUBLIC_API_HOST },
];

/**
 * The paths the API host serves: `/v1/*` and `/cursor/v1/*` (rewritten) and
 * `/api/public/*` (direct). A path equal to one of them or below it.
 */
const SERVED_PATH_PREFIXES = "(?:v1|cursor/v1|api/public)(?:/|$)";

/** `/v1/models` on the API host is `/api/public/v1/models` on the app. */
export const publicApiHostRewrites = (): HostRewrite[] => [
  {
    source: "/v1/:path*",
    has: PUBLIC_API_HOST_CONDITION,
    destination: "/api/public/v1/:path*",
  },
  {
    source: "/cursor/v1/:path*",
    has: PUBLIC_API_HOST_CONDITION,
    destination: "/api/public/cursor/v1/:path*",
  },
];

/**
 * Every other path on the API host goes to the main site. Redirects run
 * before rewrites in Next, so the source must leave the served paths alone.
 */
export const publicApiHostRedirects = (): HostRedirect[] => [
  {
    source: `/:path((?!${SERVED_PATH_PREFIXES}).*)`,
    has: PUBLIC_API_HOST_CONDITION,
    destination: MAIN_SITE_URL,
    permanent: false,
  },
];
