import { getProviderData } from "@flags-sdk/vercel";
import { createFlagsDiscoveryEndpoint } from "flags/next";
import {
  isApiKeysEnabled,
  isSignupEnabled,
  isTopupEnabled,
  isVoiceInputEnabled,
} from "@/server/flags";

export const GET = createFlagsDiscoveryEndpoint(async () =>
  getProviderData({
    isApiKeysEnabled,
    isSignupEnabled,
    isTopupEnabled,
    isVoiceInputEnabled,
  })
);
