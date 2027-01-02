import { getProviderData } from "@flags-sdk/vercel";
import { createFlagsDiscoveryEndpoint } from "flags/next";
import {
  INTEGRATION_FLAGS,
  isAccountDeletionEnabled,
  isAnswerStepsEnabled,
  isApiKeysEnabled,
  isAppExternalSignInEnabled,
  isAppIntegrationReturnEnabled,
  isAppPageEnabled,
  isChatQuestionsEnabled,
  isChatSearchEnabled,
  isClaudeThoughtTitlesEnabled,
  isIosAppExternalSignInEnabled,
  isNewLandingEnabled,
  isPaywallEnabled,
  isReferralProgramEnabled,
  isRetentionDiscountEnabled,
  isSignupEnabled,
  isSubscriptionAltPaymentsEnabled,
  isTopupAltPaymentsEnabled,
  isVkSignInEnabled,
  isYandexSignInEnabled,
} from "@/server/flags";

export const GET = createFlagsDiscoveryEndpoint(async () =>
  getProviderData({
    isAccountDeletionEnabled,
    isAnswerStepsEnabled,
    isApiKeysEnabled,
    isChatQuestionsEnabled,
    isChatSearchEnabled,
    isClaudeThoughtTitlesEnabled,
    isNewLandingEnabled,
    isPaywallEnabled,
    isReferralProgramEnabled,
    isRetentionDiscountEnabled,
    isSignupEnabled,
    isSubscriptionAltPaymentsEnabled,
    isTopupAltPaymentsEnabled,
    isAppExternalSignInEnabled,
    isIosAppExternalSignInEnabled,
    isAppIntegrationReturnEnabled,
    isAppPageEnabled,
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
