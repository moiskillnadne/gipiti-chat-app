import type {
  LinkFailureCode,
  SignInResultCode,
} from "@/lib/auth/external-sign-in-paths";
import type { SignInAttempt } from "@/server/db/schema";
import {
  isAppAttempt,
  readAppAttempt,
} from "@/server/modules/auth/external/app-sign-in";
import {
  getServiceCredentials,
  getSignInRedirectUri,
  isAppSignInAvailable,
  isExternalSignInAvailable,
} from "@/server/modules/auth/external/configuration";
import { linkService } from "@/server/modules/auth/external/link-service";
import {
  isSessionOfAttempt,
  type SessionClaims,
} from "@/server/modules/auth/external/link-session";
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
  /** The web session of the request; only linking reads it. */
  session: SessionClaims | null;
};

/** How a return ends for an attempt that links a service to an account. */
export type LinkResolution =
  | { status: "linked" }
  | { status: "link_failed"; code: LinkFailureCode };

export type CallbackResult = (ReturnResolution | LinkResolution) & {
  /** Where the visitor wanted to go. */
  returnTo: string | null;
  /** The new cookie value, set when the code step goes on. */
  browserSecret: string | null;
  /**
   * Set for an attempt of the mobile app: the return goes there, and no web
   * session may be opened.
   */
  appRedirect?: string;
};

const failed = (
  code: SignInResultCode,
  /** Only of an attempt that was matched to this browser. */
  returnTo: string | null = null
): CallbackResult => ({
  status: "failed",
  code,
  returnTo,
  browserSecret: null,
});

const settled = (resolution: LinkResolution): CallbackResult => ({
  ...resolution,
  returnTo: null,
  browserSecret: null,
});

/** A refusal as the page or the app the attempt came from can say it. */
const refused = (
  attempt: SignInAttempt,
  code: "cancelled" | "unavailable"
): CallbackResult => {
  const app = readAppAttempt(attempt);
  if (app) {
    return { ...failed(code), appRedirect: app.redirect };
  }

  return attempt.purpose === "link"
    ? settled({ status: "link_failed", code })
    : failed(code, attempt.returnTo);
};

/**
 * A return that belongs to no live attempt. A signed-in person is told on
 * «Вход и данные»: from `/login` the proxy would send them to the chat without
 * a word.
 */
const expired = (session: SessionClaims | null): CallbackResult =>
  session
    ? settled({ status: "link_failed", code: "expired" })
    : failed("expired");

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
  session,
}: CallbackInput): Promise<CallbackResult> => {
  if (!(await isExternalSignInAvailable(provider))) {
    return failed("unavailable");
  }
  if (!(isSecretShaped(state) && isSecretShaped(browserSecret))) {
    return expired(session);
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
  // A trip to a service is for these two; any other purpose is not one.
  if (attempt?.purpose !== "sign_in" && attempt?.purpose !== "link") {
    return expired(session);
  }
  // Checked again at the return. An attempt of the app whose address is not
  // ours ends here: it must not go on as a website's.
  const app = readAppAttempt(attempt);
  if (isAppAttempt(attempt) && !app) {
    return failed("unavailable");
  }
  if (app && !(await isAppSignInAvailable(app.platform))) {
    return refused(attempt, "unavailable");
  }

  if (error && !DECLINED_ERRORS.has(error)) {
    return refused(attempt, "unavailable");
  }
  if (error || !code) {
    return refused(attempt, "cancelled");
  }
  // Whoever is signed in now must be who asked for the link.
  if (attempt.purpose === "link" && !isSessionOfAttempt(session, attempt)) {
    return refused(attempt, "unavailable");
  }

  const credentials = getServiceCredentials(provider);
  if (
    !(credentials && attempt.sealedVerifier) ||
    isTooLong(code, MAX_CODE_LENGTH) ||
    isTooLong(deviceId, MAX_DEVICE_ID_LENGTH)
  ) {
    return refused(attempt, "unavailable");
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

    return refused(attempt, "unavailable");
  }

  const key = { provider, providerUserId: profile.providerUserId };
  if (attempt.purpose === "link") {
    return settled(
      await linkService({ attempt, key, email: profile.providerEmail })
    );
  }

  await saveServiceProfile(attempt.id, profile);
  let resolution: ReturnResolution;
  try {
    resolution = await resolveReturn({
      attempt: { ...attempt, ...profile },
      key,
      context,
    });
  } catch (failure) {
    if (!app) {
      throw failure;
    }
    // The app is still told: the web's error page would leave it waiting.
    logSignInFailure("callback", provider, failure);

    return refused(attempt, "unavailable");
  }

  return {
    ...resolution,
    returnTo: app ? null : attempt.returnTo,
    browserSecret:
      resolution.status === "code_needed" ? newBrowserSecret : null,
    ...(app && { appRedirect: app.redirect }),
  };
};
