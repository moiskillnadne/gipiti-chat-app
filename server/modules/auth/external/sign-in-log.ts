import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { ExternalServiceError } from "@/server/modules/auth/external/external-service";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

/**
 * The one way a failure of this flow is logged: never an address, a code, a
 * token, a state, a ticket or a service's answer.
 */
export const logSignInFailure = (
  step: string,
  provider: ExternalProviderId | null,
  error: unknown
): void => {
  console.error("[external-sign-in] failed", {
    step,
    provider,
    ...describeErrorSafely(error),
    ...(error instanceof ExternalServiceError && {
      reason: error.message,
      status: error.status,
      oauthError: error.oauthError,
    }),
  });
};
