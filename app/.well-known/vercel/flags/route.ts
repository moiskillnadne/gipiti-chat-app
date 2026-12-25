import { getProviderData } from "@flags-sdk/vercel";
import { createFlagsDiscoveryEndpoint } from "flags/next";
import {
  isApiKeysEnabled,
  isProjectsRedesignEnabled,
  isSignupEnabled,
  isTopupAltPaymentsEnabled,
  isVoiceInputEnabled,
} from "@/server/flags";

export const GET = createFlagsDiscoveryEndpoint(async () =>
  getProviderData({
    isApiKeysEnabled,
    isProjectsRedesignEnabled,
    isSignupEnabled,
    isTopupAltPaymentsEnabled,
    isVoiceInputEnabled,
  })
);
