import { getAvailableExternalProviders } from "@/server/modules/auth/external/configuration";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

/** The page with the email form must not wait for a slow flag read. */
export const PROVIDERS_TIMEOUT_MS = 500;

/**
 * The services `/login` and `/register` offer, in both versions of the pages.
 * A read that fails or takes too long offers none, and says so in the log.
 */
export const loadSignInProviders = async (): Promise<ExternalProviderId[]> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ExternalProviderId[]>((resolve) => {
    timer = setTimeout(() => {
      console.error("[external-sign-in] reading the services timed out");
      resolve([]);
    }, PROVIDERS_TIMEOUT_MS);
  });

  try {
    return await Promise.race([getAvailableExternalProviders(), timeout]);
  } finally {
    clearTimeout(timer);
  }
};
