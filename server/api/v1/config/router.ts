import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { toConfigDto } from "@/server/api/v1/_mappers/config";
import { v1 } from "@/server/api/v1/implementer";
import { readClientReleaseSettings } from "@/server/env";
import { isSignupEnabled } from "@/server/flags";
import { getBlobReadFront } from "@/server/integrations/blob/blob-read-front";
import {
  getAvailableExternalProviders,
  isAppSignInAvailable,
} from "@/server/modules/auth/external/configuration";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { getAppOrigin } from "@/server/modules/integrations/integration-config";

export const configRouter = {
  get: v1.config.get.handler(async ({ context }) => {
    const [isSignupOn, minorUnits, providers, isAppSignInOn] =
      await Promise.all([
        isSignupEnabled(),
        getMinorUnits(DEFAULT_CURRENCY_CODE),
        getAvailableExternalProviders(),
        isAppSignInAvailable(),
      ]);

    return toConfigDto({
      isSignupEnabled: isSignupOn,
      minorUnits,
      // Only apps read this: a service is named when an app can use it.
      signInServices: isAppSignInOn ? providers : [],
      clients: {
        ios: readClientReleaseSettings("ios"),
        android: readClientReleaseSettings("android"),
      },
      readFront: getBlobReadFront(context.request.headers),
      appOrigin: getAppOrigin(),
    });
  }),
};
