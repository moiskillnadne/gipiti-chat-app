import { getProviderData } from "@flags-sdk/vercel";
import { createFlagsDiscoveryEndpoint } from "flags/next";
import {
  isApiKeysEnabled,
  isSignupEnabled,
  isTopupAltPaymentsEnabled,
  isVoiceInputEnabled,
} from "@/server/flags";

export const GET = createFlagsDiscoveryEndpoint(async () =>
  getProviderData({
    isApiKeysEnabled,
    isSignupEnabled,
    isTopupAltPaymentsEnabled,
    isVoiceInputEnabled,
  })
);
