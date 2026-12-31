import { getProviderData } from "@flags-sdk/vercel";
import { createFlagsDiscoveryEndpoint } from "flags/next";
import {
  INTEGRATION_FLAGS,
  isAnswerStepsEnabled,
  isApiKeysEnabled,
  isAppExternalSignInEnabled,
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
    isAnswerStepsEnabled,
    isApiKeysEnabled,
    isChatQuestionsEnabled,
    isClaudeThoughtTitlesEnabled,
    isNewLandingEnabled,
    isReferralProgramEnabled,
    isSignupEnabled,
    isTopupAltPaymentsEnabled,
    isAppExternalSignInEnabled,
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
