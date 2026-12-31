import { getProviderData } from "@flags-sdk/vercel";
import { createFlagsDiscoveryEndpoint } from "flags/next";
import {
  INTEGRATION_FLAGS,
  isAccountDeletionEnabled,
  isAnswerStepsEnabled,
  isApiKeysEnabled,
  isAppExternalSignInEnabled,
  isAppIntegrationReturnEnabled,
  isChatQuestionsEnabled,
  isClaudeThoughtTitlesEnabled,
  isNewLandingEnabled,
  isReferralProgramEnabled,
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
    isClaudeThoughtTitlesEnabled,
    isNewLandingEnabled,
    isReferralProgramEnabled,
    isSignupEnabled,
    isTopupAltPaymentsEnabled,
    isAppExternalSignInEnabled,
    isAppIntegrationReturnEnabled,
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
