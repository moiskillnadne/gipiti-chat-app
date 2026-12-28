import { getProviderData } from "@flags-sdk/vercel";
import { createFlagsDiscoveryEndpoint } from "flags/next";
import {
  isApiKeysEnabled,
  isIntegrationsEnabled,
  isSignupEnabled,
  isTopupAltPaymentsEnabled,
} from "@/server/flags";

export const GET = createFlagsDiscoveryEndpoint(async () =>
  getProviderData({
    isApiKeysEnabled,
    isIntegrationsEnabled,
    isSignupEnabled,
    isTopupAltPaymentsEnabled,
  })
);
