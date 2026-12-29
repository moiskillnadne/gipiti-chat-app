import { getAvailableExternalProviders } from "@/server/modules/auth/external/configuration";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

/** The page with the email form must not wait for a slow flag read. */
export const PROVIDERS_TIMEOUT_MS = 500;

export type SignInProviders = {
  providers: ExternalProviderId[];
  /** Read in time and none is on; false when nothing is known. */
  isOff: boolean;
};

/**
 * The services `/login` and `/register` offer, in both versions of the pages.
 * A read that fails or takes too long offers none, and says so in the log.
 *
 * `pageWait` is what the page waits for anyway. The limit starts after it, so
 * a cold server does not lose the buttons while the page is waiting.
 */
export const loadSignInProviders = async (
  pageWait: Promise<unknown> = Promise.resolve()
): Promise<SignInProviders> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isAnswered = false;
  const startLimit = (): Promise<SignInProviders> =>
    new Promise((resolve) => {
      if (isAnswered) {
        return;
      }
      timer = setTimeout(() => {
        console.error("[external-sign-in] reading the services timed out");
        resolve({ providers: [], isOff: false });
      }, PROVIDERS_TIMEOUT_MS);
    });

  try {
    return await Promise.race([
      getAvailableExternalProviders().then((providers) => ({
        providers,
        isOff: providers.length === 0,
      })),
      // A failure of the page's own read is the page's to report.
      pageWait.then(startLimit, startLimit),
    ]);
  } finally {
    isAnswered = true;
    clearTimeout(timer);
  }
};
