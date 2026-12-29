import { getProviderData } from "@flags-sdk/vercel";
import { createFlagsDiscoveryEndpoint } from "flags/next";
import {
  INTEGRATION_FLAGS,
  isApiKeysEnabled,
  isChatQuestionsEnabled,
  isReferralProgramEnabled,
  isSignupEnabled,
  isTopupAltPaymentsEnabled,
} from "@/server/flags";

export const GET = createFlagsDiscoveryEndpoint(async () =>
  getProviderData({
    isApiKeysEnabled,
    isChatQuestionsEnabled,
    isReferralProgramEnabled,
    isSignupEnabled,
    isTopupAltPaymentsEnabled,
    ...Object.fromEntries(
      Object.values(INTEGRATION_FLAGS).map((integrationFlag) => [
        integrationFlag.key,
        integrationFlag,
      ])
    ),
  })
);
