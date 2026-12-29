import type { SignInResultCode } from "@/lib/auth/external-sign-in-paths";
import {
  getServiceCredentials,
  getSignInRedirectUri,
  isExternalSignInAvailable,
} from "@/server/modules/auth/external/configuration";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";
import {
  saveServiceProfile,
  spendState,
} from "@/server/modules/auth/external/queries/sign-in-attempts";
import type { RegistrationContext } from "@/server/modules/auth/external/registration-context";
import {
  type ReturnResolution,
  resolveReturn,
} from "@/server/modules/auth/external/resolve-return";
import {
  createSecret,
  isSecretShaped,
  openVerifier,
} from "@/server/modules/auth/external/secrets";
import { EXTERNAL_SERVICES } from "@/server/modules/auth/external/services";
import { logSignInFailure } from "@/server/modules/auth/external/sign-in-log";
import { normalizeEmail } from "@/server/modules/auth/normalize-email";
import { hashToken } from "@/server/modules/auth/reset-token";

const MAX_CODE_LENGTH = 2048;
const MAX_DEVICE_ID_LENGTH = 512;
/** `error` values that mean the person said no. */
const DECLINED_ERRORS = new Set(["access_denied", "user_denied"]);

export type CallbackInput = {
  provider: ExternalProviderId;
  state: string | null;
  code: string | null;
  deviceId: string | null;
  error: string | null;
  /** The browser cookie's value. */
  browserSecret: string | undefined;
  context: RegistrationContext;
};

export type CallbackResult = ReturnResolution & {
  /** Where the visitor wanted to go. */
  returnTo: string | null;
  /** The new cookie value, set when the code step goes on. */
  browserSecret: string | null;
};

const failed = (code: SignInResultCode): CallbackResult => ({
  status: "failed",
  code,
  returnTo: null,
  browserSecret: null,
});

const isTooLong = (value: string | null, limit: number): boolean =>
  value !== null && value.length > limit;

/**
 * A person is back from a service: spend the attempt, read who they are and
 * decide what happens to them.
 */
export const finishCallback = async ({
  provider,
  state,
  code,
  deviceId,
  error,
  browserSecret,
  context,
}: CallbackInput): Promise<CallbackResult> => {
  if (!(await isExternalSignInAvailable(provider))) {
    return failed("unavailable");
  }
  if (!(isSecretShaped(state) && isSecretShaped(browserSecret))) {
    return failed("expired");
  }

  const stateHash = hashToken(state);
  const newBrowserSecret = createSecret();
  const attempt = await spendState({
    stateHash,
    browserHash: hashToken(browserSecret),
    provider,
    newBrowserHash: hashToken(newBrowserSecret),
    now: new Date(),
  });
  if (attempt?.purpose !== "sign_in") {
    return failed("expired");
  }

  if (error && !DECLINED_ERRORS.has(error)) {
    return failed("unavailable");
  }
  if (error || !code) {
    return failed("cancelled");
  }

  const credentials = getServiceCredentials(provider);
  if (
    !(credentials && attempt.sealedVerifier) ||
    isTooLong(code, MAX_CODE_LENGTH) ||
    isTooLong(deviceId, MAX_DEVICE_ID_LENGTH)
  ) {
    return failed("unavailable");
  }

  let profile: { providerUserId: string; providerEmail: string | null };
  try {
    const read = await EXTERNAL_SERVICES[provider].fetchProfile({
      credentials,
      redirectUri: getSignInRedirectUri(provider),
      code,
      codeVerifier: openVerifier(attempt.sealedVerifier, stateHash),
      state,
      deviceId,
    });
    profile = {
      providerUserId: read.providerUserId,
      providerEmail: read.email ? normalizeEmail(read.email) : null,
    };
  } catch (failure) {
    logSignInFailure("profile", provider, failure);

    return failed("unavailable");
  }

  await saveServiceProfile(attempt.id, profile);
  const resolution = await resolveReturn({
    attempt: { ...attempt, ...profile },
    key: { provider, providerUserId: profile.providerUserId },
    context,
  });

  return {
    ...resolution,
    returnTo: attempt.returnTo,
    browserSecret:
      resolution.status === "code_needed" ? newBrowserSecret : null,
  };
};
