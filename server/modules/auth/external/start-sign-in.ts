import {
  DEFAULT_REDIRECT_PATH,
  getSafeRedirectPath,
} from "@/lib/auth/safe-redirect-path";
import { checkSignInStartRateLimit } from "@/server/http/rate-limit";
import {
  type AppSignIn,
  toStoredAppSignIn,
} from "@/server/modules/auth/external/app-sign-in";
import {
  ATTEMPT_TTL_MS,
  MAX_RETURN_TO_LENGTH,
} from "@/server/modules/auth/external/attempt-policy";
import {
  getServiceCredentials,
  getSignInRedirectUri,
  isAppSignInAvailable,
  isExternalSignInAvailable,
} from "@/server/modules/auth/external/configuration";
import type { SessionClaims } from "@/server/modules/auth/external/link-session";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";
import { insertSignInAttempt } from "@/server/modules/auth/external/queries/sign-in-attempts";
import {
  createSecret,
  sealVerifier,
  toCodeChallenge,
} from "@/server/modules/auth/external/secrets";
import { EXTERNAL_SERVICES } from "@/server/modules/auth/external/services";
import { hashToken } from "@/server/modules/auth/reset-token";
import { getAppOrigin } from "@/server/modules/integrations/integration-config";

export type StartSignInResult =
  | {
      status: "started";
      authorizationUrl: string;
      /** Goes into the browser's cookie; only its hash is stored. */
      browserSecret: string;
    }
  | { status: "unavailable" }
  | { status: "rate_limited" };

const toStoredReturnPath = (returnTo: string | null): string => {
  const path = getSafeRedirectPath(returnTo, getAppOrigin());

  return path.length > MAX_RETURN_TO_LENGTH ? DEFAULT_REDIRECT_PATH : path;
};

/** Prepares one trip to a service and remembers which browser set off. */
export const startSignIn = async ({
  provider,
  returnTo,
  ip,
  linkTo = null,
  app = null,
}: {
  provider: ExternalProviderId;
  returnTo: string | null;
  ip: string | null;
  /** The signed-in session that asked to link the service to its account. */
  linkTo?: SessionClaims | null;
  /** The mobile app that asked to sign in; never together with `linkTo`. */
  app?: AppSignIn | null;
}): Promise<StartSignInResult> => {
  const credentials = (await isExternalSignInAvailable(provider))
    ? getServiceCredentials(provider)
    : null;
  if (!credentials || (app && !(await isAppSignInAvailable(app.platform)))) {
    return { status: "unavailable" };
  }
  if (!(await checkSignInStartRateLimit(ip)).success) {
    return { status: "rate_limited" };
  }

  const state = createSecret();
  const stateHash = hashToken(state);
  const codeVerifier = createSecret();
  const browserSecret = createSecret();

  await insertSignInAttempt({
    purpose: linkTo ? "link" : "sign_in",
    ...(linkTo && {
      userId: linkTo.userId,
      accountTokenVersion: linkTo.tokenVersion,
    }),
    provider,
    stateHash,
    browserHash: hashToken(browserSecret),
    sealedVerifier: sealVerifier(codeVerifier, stateHash),
    ...(app
      ? toStoredAppSignIn(app)
      : { returnTo: toStoredReturnPath(returnTo) }),
    expiresAt: new Date(Date.now() + ATTEMPT_TTL_MS),
  });

  return {
    status: "started",
    browserSecret,
    authorizationUrl: EXTERNAL_SERVICES[provider].buildAuthorizationUrl({
      clientId: credentials.clientId,
      redirectUri: getSignInRedirectUri(provider),
      state,
      codeChallenge: toCodeChallenge(codeVerifier),
      // A trip of the app always asks the person: a consent given before must
      // not let another app on the phone through in silence.
      ...(app && { isConsentForced: true }),
    }),
  };
};
