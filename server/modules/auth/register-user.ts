import { ChatSDKError } from "@/lib/errors";
import type { UtmData } from "@/lib/utm/constants";
import type { User } from "@/server/db/schema";
import { isSignupEnabled } from "@/server/flags";
import { TRUSTED_PROXY_IPS, toRateLimitIpKey } from "@/server/http/client-ip";
import { checkRegisterRateLimit } from "@/server/http/rate-limit";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { type Account, toAccount } from "@/server/modules/auth/account";
import { isDisposableEmail } from "@/server/modules/auth/disposable-email-domains";
import { isAcceptablePassword } from "@/server/modules/auth/password-policy";
import type { RegistrationGeo } from "@/server/modules/auth/registration-geo";
import type { SignupSignals } from "@/server/modules/auth/signup-bonus-policy";
import { isInvitingReferralCode } from "@/server/modules/referrals/is-inviting-referral-code";
import { recordReferral } from "@/server/modules/referrals/record-referral";
import {
  type AccountCreationHooks,
  createExternalUser,
  createUser,
  createUserWithDeferredWelcomeGrant,
  DuplicateEmailError,
} from "@/server/modules/users/queries/create-user";
import { getUserByEmail } from "@/server/modules/users/queries/get-by-email";
import type { SignupPlatform } from "@/server/modules/users/signup-platform";

export type RegisterUserInput = {
  /** A syntactically valid email; the caller checks the format. */
  email: string;
  password: string;
  /** The caller's address, or null when it is not known. */
  ip: string | null;
  utm?: UtmData;
  geo: RegistrationGeo;
  /** The device cookie's id (the website only); null or absent otherwise. */
  deviceId?: string | null;
  /** The analytics cookie's id (the website only); stored, never judged. */
  anonymousId?: string | null;
  /**
   * Set for a sign-up through the API (`ios`, `android`). Such an account
   * gets its welcome grant when the email is verified, not now: the API is
   * easy to script, and the platform is whatever the caller says it is, so
   * the rule depends on the door that was used, not on the value: any
   * platform at all, as opposed to none, defers the grant.
   */
  signupPlatform?: SignupPlatform;
  /**
   * The code of the referral link the visitor came through, from the website's
   * cookie. The visitor did not type it, so a code that does not invite never
   * stops the sign-up; see `registerInvitedUser` for a code that was typed.
   */
  referralCode?: string | null;
};

export type RegisterUserResult =
  | { status: "registered"; account: Account }
  /** Sign-up is switched off by the `isSignupEnabled` flag. */
  | { status: "signup_disabled" }
  | { status: "weak_password" }
  | { status: "rate_limited" }
  /** The sign-up limit could not be checked, so the request is refused. */
  | { status: "limiter_unavailable" }
  | { status: "disposable_email" }
  | { status: "user_exists" };

/**
 * A sign-up with a code the person typed (API only). The code can be given
 * only here, so one that does not invite stops the sign-up before any account
 * is written.
 */
export type RegisterInvitedUserInput = Omit<
  RegisterUserInput,
  "referralCode"
> & { invitationCode: string };

export type RegisterInvitedUserResult =
  | RegisterUserResult
  | { status: "invalid_referral_code" };

/**
 * The signals the bonus decision reads. The address key is dropped when the
 * address is one of our own proxies: the proxy secret is then broken, and all
 * of Russia would share one key and lose the bonuses.
 */
const buildSignupSignals = (
  ip: string | null,
  deviceId: string | null
): SignupSignals => {
  if (ip === null) {
    return { ipKey: null, deviceId };
  }

  const ipKey = toRateLimitIpKey(ip);

  // `toRateLimitIpKey` maps an IPv4-mapped address to its IPv4 form.
  if (TRUSTED_PROXY_IPS.has(ipKey)) {
    console.warn(
      "[signup] client address is the proxy's; the address check is skipped"
    );
    return { ipKey: null, deviceId };
  }

  return { ipKey, deviceId };
};

/**
 * The account already exists, so a failure here only loses the referral. No
 * retry can find it again (the code is stored nowhere else), so the owner is
 * told.
 */
const recordReferralSafely = async (
  friendUserId: string,
  referralCode: string
): Promise<void> => {
  try {
    await recordReferral({ friendUserId, referralCode });
  } catch (error) {
    const failure = describeErrorSafely(error);
    console.error("[referral] could not record", { friendUserId, ...failure });
    scheduleOpsAlert({
      key: "referral-record-failed",
      dedupeId: friendUserId,
      title: "Приглашение не записано при регистрации",
      message:
        "Аккаунт создан, а связь с пригласившим не сохранилась, и сама она не восстановится: ни друг, ни пригласивший бонус не получат. Если пригласивший напишет в поддержку, начислите вручную.",
      details: { userId: friendUserId, ...failure },
    });
  }
};

type SignupDetails = Omit<RegisterUserInput, "password" | "signupPlatform">;

type SignupRefusal =
  | { status: "signup_disabled" }
  | { status: "weak_password" }
  | { status: "rate_limited" }
  | { status: "limiter_unavailable" }
  | { status: "disposable_email" }
  | { status: "user_exists" };

/**
 * The refusals that say nothing about the accounts we have, in this order: the
 * sign-up flag, the password rule (null: an account without one), the
 * per-address limit, the throwaway-mailbox list.
 */
const refuseSignupRequest = async (
  { email, ip }: Pick<RegisterUserInput, "email" | "ip">,
  password: string | null
): Promise<Exclude<SignupRefusal, { status: "user_exists" }> | null> => {
  // Sign-up can be switched off remotely.
  if (!(await isSignupEnabled())) {
    return { status: "signup_disabled" };
  }

  if (password !== null && !isAcceptablePassword(password)) {
    return { status: "weak_password" };
  }

  const rateLimitResult = await checkRegisterRateLimit(ip);
  if (rateLimitResult.isUnavailable) {
    return { status: "limiter_unavailable" };
  }
  if (!rateLimitResult.success) {
    return { status: "rate_limited" };
  }

  return isDisposableEmail(email) ? { status: "disposable_email" } : null;
};

const refuseTakenEmail = async (
  email: string
): Promise<{ status: "user_exists" } | null> => {
  const existingUser = await getUserByEmail(email);

  return existingUser ? { status: "user_exists" } : null;
};

/**
 * The checks of every sign-up: `refuseSignupRequest`, then an existing account.
 * Null when the sign-up may go on.
 */
const refuseSignup = async (
  input: Pick<RegisterUserInput, "email" | "ip">,
  password: string | null
): Promise<SignupRefusal | null> =>
  (await refuseSignupRequest(input, password)) ??
  (await refuseTakenEmail(input.email));

/**
 * `isInvitingReferralCode` with a failure that can be logged. A failed query's
 * message and params list the code, so the error goes no further.
 *
 * @throws ChatSDKError when the code cannot be checked
 */
const checkTypedCode = async (referralCode: string): Promise<boolean> => {
  try {
    return await isInvitingReferralCode(referralCode);
  } catch (error) {
    console.error(
      "[referral] could not check a typed code",
      describeErrorSafely(error)
    );
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to check a referral code"
    );
  }
};

const collectSignals = ({
  ip,
  deviceId = null,
  anonymousId = null,
}: SignupDetails): SignupSignals => ({
  ...buildSignupSignals(ip, deviceId),
  ...(anonymousId !== null && { anonymousId }),
});

/** Writes the account with `create` and records who invited it. */
const createRegisteredAccount = async (
  create: () => Promise<User>,
  referralCode: string | null
): Promise<
  { status: "registered"; account: Account } | { status: "user_exists" }
> => {
  try {
    const user = await create();

    if (referralCode !== null) {
      await recordReferralSafely(user.id, referralCode);
    }

    return { status: "registered", account: toAccount(user) };
  } catch (error) {
    // Lost the race against a concurrent sign-up with the same address: the
    // unique index rejected the insert. Same outcome as the check above.
    if (error instanceof DuplicateEmailError) {
      return { status: "user_exists" };
    }

    throw error;
  }
};

/** The account of a sign-up with a password, once nothing refuses it. */
const createPasswordAccount = (
  input: RegisterUserInput
): Promise<RegisterUserResult> => {
  const {
    email,
    password,
    utm,
    geo,
    signupPlatform,
    referralCode = null,
  } = input;
  const signals = collectSignals(input);

  return createRegisteredAccount(
    () =>
      signupPlatform === undefined
        ? createUser(email, password, utm, geo, signals)
        : createUserWithDeferredWelcomeGrant({
            email,
            password,
            utmData: utm,
            registrationGeo: geo,
            signupPlatform,
            signals,
          }),
    referralCode
  );
};

/**
 * Creates an account with a password; see `refuseSignup` for the checks.
 *
 * @throws whatever `createUser` throws, except a lost race for the email,
 * which is reported as `user_exists`
 */
export const registerUser = async (
  input: RegisterUserInput
): Promise<RegisterUserResult> => {
  const refusal = await refuseSignup(input, input.password);

  return refusal ?? (await createPasswordAccount(input));
};

/**
 * `registerUser` for a typed invitation code; spaces around it and its case
 * are forgiven. The code is checked after the sign-up limit, which so also
 * bounds the guessing of codes, and before the existing-account lookup: a bad
 * code is answered the same for a taken and a free email.
 *
 * @throws as `registerUser`, and ChatSDKError when the code cannot be checked:
 * no account is written then
 */
export const registerInvitedUser = async ({
  invitationCode,
  ...input
}: RegisterInvitedUserInput): Promise<RegisterInvitedUserResult> => {
  const refusal = await refuseSignupRequest(input, input.password);
  if (refusal) {
    return refusal;
  }

  const referralCode = invitationCode.trim().toLowerCase();
  if (!(await checkTypedCode(referralCode))) {
    return { status: "invalid_referral_code" };
  }

  return (
    (await refuseTakenEmail(input.email)) ??
    (await createPasswordAccount({ ...input, referralCode }))
  );
};

export type RegisterExternalUserInput = SignupDetails & {
  /** True when the person entered our code from a letter to this address. */
  isEmailVerified: boolean;
  /** Write the identity together with the account. */
  hooks: AccountCreationHooks;
  /**
   * Set for a sign-up the mobile app started: as with `registerUser`, the
   * welcome grant waits for a proven address.
   */
  signupPlatform?: SignupPlatform;
};

export type RegisterExternalUserResult = Exclude<
  RegisterUserResult,
  { status: "weak_password" }
>;

/**
 * Creates an account without a password, for a sign-up through a sign-in
 * service: the same checks, signals, bonus decision and referral as
 * `registerUser`.
 *
 * @throws whatever the hooks throw: nothing is written then
 */
export const registerExternalUser = async (
  input: RegisterExternalUserInput
): Promise<RegisterExternalUserResult> => {
  const {
    email,
    utm,
    geo,
    isEmailVerified,
    hooks,
    signupPlatform,
    referralCode = null,
  } = input;
  const refusal = await refuseSignup(input, null);
  if (refusal && refusal.status !== "weak_password") {
    return refusal;
  }

  const signals = collectSignals(input);

  return await createRegisteredAccount(
    () =>
      createExternalUser({
        email,
        isEmailVerified,
        hooks,
        utmData: utm,
        registrationGeo: geo,
        signupPlatform,
        signals,
      }),
    referralCode
  );
};
