import { track } from "@/client/shared/analytics/analytics";
import {
  buildLoginResultPath,
  type SignInResultCode,
} from "@/lib/auth/external-sign-in-paths";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

/** Ends a sign-in the code pages cannot finish; `/login` says why. */
export const leaveToLogin = (
  code: SignInResultCode,
  provider: ExternalProviderId
): void => {
  track("signup_failed", { reason: code, method: provider });
  window.location.assign(buildLoginResultPath(code, provider));
};
