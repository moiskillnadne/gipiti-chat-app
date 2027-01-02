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
  isLifecycleEmailsEnabled,
  isNewLandingEnabled,
  isPaywallEnabled,
  isReferralProgramEnabled,
  isRetentionDiscountEnabled,
  isSignupEnabled,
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
    isLifecycleEmailsEnabled,
    isNewLandingEnabled,
    isPaywallEnabled,
    isReferralProgramEnabled,
    isRetentionDiscountEnabled,
    isSignupEnabled,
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
