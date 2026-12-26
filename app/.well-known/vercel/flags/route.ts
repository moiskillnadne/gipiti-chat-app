import { getProviderData } from "@flags-sdk/vercel";
import { createFlagsDiscoveryEndpoint } from "flags/next";
import {
  isAccountRedesignEnabled,
  isApiKeysEnabled,
  isIntegrationsEnabled,
  isMemoryEnabled,
  isSignupEnabled,
  isTopupAltPaymentsEnabled,
  isVoiceInputEnabled,
} from "@/server/flags";

export const GET = createFlagsDiscoveryEndpoint(async () =>
  getProviderData({
    isAccountRedesignEnabled,
    isApiKeysEnabled,
    isIntegrationsEnabled,
    isMemoryEnabled,
    isSignupEnabled,
    isTopupAltPaymentsEnabled,
    isVoiceInputEnabled,
  })
);
