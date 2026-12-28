import { SITE_URL } from "@/lib/seo/site";
import {
  getIntegrationProvider,
  type IntegrationProviderId,
} from "@/server/modules/integrations/catalog";
import { isSealingConfigured } from "@/server/modules/integrations/sealed-secret";

export const INTEGRATION_CALLBACK_PATH = "/api/integrations/callback";

/** One MCP request, connecting included. Below the 45 s a stop waits for tools. */
export const MCP_CALL_TIMEOUT_MS = 30_000;
/** How long a proposed change waits for the names of what it changes. */
export const TARGET_LABELS_TIMEOUT_MS = 5000;
/** One of several reads for those names: a hung one must not cost the rest. */
export const TARGET_LABELS_READ_TIMEOUT_MS = TARGET_LABELS_TIMEOUT_MS - 1000;
/** A request to an authorization server. */
export const OAUTH_REQUEST_TIMEOUT_MS = 10_000;
/** How long the user has to finish the consent screen. */
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
/** A token that expires sooner than this is refreshed before use. */
export const TOKEN_REFRESH_MARGIN_MS = 120_000;
/** One refresh may hold the lease this long. */
export const TOKEN_REFRESH_LEASE_MS = 20_000;
/** The stored list of tools is read again after this. */
export const TOOL_LIST_TTL_MS = 24 * 60 * 60 * 1000;
/** How long an action waits for the user's answer. */
export const ACTION_TTL_MS = 24 * 60 * 60 * 1000;
/** A confirmed action still running after this was cut off by the platform. */
export const ACTION_RUN_LIMIT_MS = 2 * 60 * 1000;

/** Descriptions and schemas one lookup returns, the first tool aside. */
export const MAX_FOUND_CHARS = 24_000;
/** What the names of the other tools add to a lookup's result. */
export const FOUND_NAMES_CHARS = 4500;

/** Calls to services in one answer, and the text one of them may return. */
export const MAX_INTEGRATION_CALLS_PER_TURN = 15;
export const MAX_RESULT_CHARS = 16_000;
export const MAX_ACTION_SUMMARY_CHARS = 2000;

export type GoogleClient = { clientId: string; clientSecret: string };

export const getGoogleClient = (): GoogleClient | null => {
  const clientId = process.env.GOOGLE_MCP_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_MCP_CLIENT_SECRET?.trim();

  return clientId && clientSecret ? { clientId, clientSecret } : null;
};

/** The site's own origin, where the consent screens send the user back. */
export const getAppOrigin = (): string =>
  new URL(process.env.NEXT_PUBLIC_APP_URL?.trim() || SITE_URL).origin;

export const getRedirectUri = (): string =>
  `${getAppOrigin()}${INTEGRATION_CALLBACK_PATH}`;

/** Whether this deployment has what connecting the service needs. */
export const isProviderConfigured = (
  providerId: IntegrationProviderId
): boolean => {
  if (!isSealingConfigured()) {
    return false;
  }
  const { auth } = getIntegrationProvider(providerId);
  switch (auth.kind) {
    case "google":
      return getGoogleClient() !== null;
    case "discovered":
    case "token":
      return true;
    default: {
      const unhandled: never = auth;
      throw new Error(`Unhandled auth: ${JSON.stringify(unhandled)}`);
    }
  }
};
