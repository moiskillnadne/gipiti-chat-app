import { withAppRelease } from "@/lib/app-release/client-settings";
import { getAppRelease } from "@/lib/app-release/get-app-release";
import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { readClientPlatform } from "@/server/api/_kit/client-version";
import { toConfigDto } from "@/server/api/v1/_mappers/config";
import { v1 } from "@/server/api/v1/implementer";
import { readClientReleaseSettings } from "@/server/env";
import {
  isAppPageOnForEveryone,
  isReferralProgramEnabled,
  isSignupEnabled,
} from "@/server/flags";
import { getBlobReadFront } from "@/server/integrations/blob/blob-read-front";
import {
  getAvailableExternalProviders,
  isAppSignInAvailable,
} from "@/server/modules/auth/external/configuration";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { getAppOrigin } from "@/server/modules/integrations/integration-config";

export const configRouter = {
  get: v1.config.get.handler(async ({ context }) => {
    const release = getAppRelease();
    const [
      isSignupOn,
      isReferralOn,
      minorUnits,
      providers,
      isAppSignInOn,
      isAppPageOn,
    ] = await Promise.all([
      isSignupEnabled(),
      // No user: the field is shown on the sign-up screen.
      isReferralProgramEnabled.run({ identify: {} }),
      getMinorUnits(DEFAULT_CURRENCY_CODE),
      getAvailableExternalProviders(),
      // The header only decides what is shown: it opens nothing.
      isAppSignInAvailable(readClientPlatform(context.request.headers)),
      // With no release there is nothing to ask the flag about.
      release ? isAppPageOnForEveryone() : false,
    ]);

    return toConfigDto({
      isSignupEnabled: isSignupOn,
      isReferralProgramOn: isReferralOn,
      minorUnits,
      // Only apps read this: a service is named when an app can use it.
      signInServices: isAppSignInOn ? providers : [],
      clients: {
        ios: readClientReleaseSettings("ios"),
        android: withAppRelease(
          readClientReleaseSettings("android"),
          isAppPageOn ? release : null
        ),
      },
      readFront: getBlobReadFront(context.request.headers),
      appOrigin: getAppOrigin(),
    });
  }),
};
