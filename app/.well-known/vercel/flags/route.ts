import { getProviderData } from "@flags-sdk/vercel";
import { createFlagsDiscoveryEndpoint } from "flags/next";
import {
  INTEGRATION_FLAGS,
  isApiKeysEnabled,
  isChatQuestionsEnabled,
  isNewLandingEnabled,
  isReferralProgramEnabled,
  isSignupEnabled,
  isTopupAltPaymentsEnabled,
  isVkSignInEnabled,
  isYandexSignInEnabled,
} from "@/server/flags";

export const GET = createFlagsDiscoveryEndpoint(async () =>
  getProviderData({
    isApiKeysEnabled,
    isChatQuestionsEnabled,
    isNewLandingEnabled,
    isReferralProgramEnabled,
    isSignupEnabled,
    isTopupAltPaymentsEnabled,
    isVkSignInEnabled,
    isYandexSignInEnabled,
    ...Object.fromEntries(
      Object.values(INTEGRATION_FLAGS).map((integrationFlag) => [
        integrationFlag.key,
        integrationFlag,
      ])
    ),
  })
);
