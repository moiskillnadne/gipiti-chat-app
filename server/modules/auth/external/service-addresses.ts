import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

export type ServiceAddresses = {
  authorize: string;
  token: string;
  profile: string;
};

// Unproven until the live check with real applications: that both services
// accept requests from Vercel's servers.
const REAL_ADDRESSES: Record<ExternalProviderId, ServiceAddresses> = {
  yandex: {
    authorize: "https://oauth.yandex.ru/authorize",
    token: "https://oauth.yandex.ru/token",
    profile: "https://login.yandex.ru/info?format=json",
  },
  vk: {
    authorize: "https://id.vk.ru/authorize",
    token: "https://id.vk.ru/oauth2/auth",
    profile: "https://id.vk.ru/oauth2/user_info",
  },
};

const DOUBLE_PATHS: Record<ExternalProviderId, ServiceAddresses> = {
  yandex: {
    authorize: "/yandex/authorize",
    token: "/yandex/token",
    profile: "/yandex/info?format=json",
  },
  vk: {
    authorize: "/vk/authorize",
    token: "/vk/oauth2/auth",
    profile: "/vk/oauth2/user_info",
  },
};

const DOUBLE_HOSTNAMES = new Set(["localhost", "127.0.0.1"]);

let hasReportedIgnoredDouble = false;

const reportIgnoredDouble = (): null => {
  if (!hasReportedIgnoredDouble) {
    hasReportedIgnoredDouble = true;
    console.error(
      "[external-sign-in] SIGN_IN_SERVICE_DOUBLE_ORIGIN is set and ignored: it works only outside production, outside Vercel and for localhost"
    );
  }

  return null;
};

/**
 * The origin of the local stand-in for the services (tests, manual checks), or
 * null. A redirect to it hands a sign-in to whoever runs it, so every
 * condition must hold.
 */
const readDoubleOrigin = (): string | null => {
  const configured = process.env.SIGN_IN_SERVICE_DOUBLE_ORIGIN;
  if (!configured) {
    return null;
  }

  // An empty value is unset: Playwright empties the two that `vercel env pull`
  // leaves in `.env.local`.
  const isDeployed =
    process.env.NODE_ENV === "production" ||
    Boolean(process.env.VERCEL) ||
    Boolean(process.env.VERCEL_ENV);
  if (isDeployed || !URL.canParse(configured)) {
    return reportIgnoredDouble();
  }

  const url = new URL(configured);
  const isLocal =
    (url.protocol === "http:" || url.protocol === "https:") &&
    DOUBLE_HOSTNAMES.has(url.hostname);

  return isLocal ? url.origin : reportIgnoredDouble();
};

export const getServiceAddresses = (
  provider: ExternalProviderId
): ServiceAddresses => {
  const doubleOrigin = readDoubleOrigin();
  if (doubleOrigin === null) {
    return REAL_ADDRESSES[provider];
  }

  const paths = DOUBLE_PATHS[provider];

  return {
    authorize: `${doubleOrigin}${paths.authorize}`,
    token: `${doubleOrigin}${paths.token}`,
    profile: `${doubleOrigin}${paths.profile}`,
  };
};
