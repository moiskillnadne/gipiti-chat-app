import type { UtmData } from "@/lib/utm/constants";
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
import { recordReferral } from "@/server/modules/referrals/record-referral";
import {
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
  /** The code of the referral link the visitor came through (website only). */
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

/**
 * Creates an account. The checks run in this order: the sign-up flag, the
 * password rule, the per-address limit, the throwaway-mailbox list, an
 * existing account.
 *
 * @throws whatever `createUser` throws, except a lost race for the email,
 * which is reported as `user_exists`
 */
export const registerUser = async ({
  email,
  password,
  ip,
  utm,
  geo,
  deviceId = null,
  anonymousId = null,
  signupPlatform,
  referralCode = null,
}: RegisterUserInput): Promise<RegisterUserResult> => {
  // Sign-up can be switched off remotely.
  if (!(await isSignupEnabled())) {
    return { status: "signup_disabled" };
  }

  if (!isAcceptablePassword(password)) {
    return { status: "weak_password" };
  }

  const rateLimitResult = await checkRegisterRateLimit(ip);
  if (rateLimitResult.isUnavailable) {
    return { status: "limiter_unavailable" };
  }
  if (!rateLimitResult.success) {
    return { status: "rate_limited" };
  }

  if (isDisposableEmail(email)) {
    return { status: "disposable_email" };
  }

  const existingUser = await getUserByEmail(email);
  if (existingUser) {
    return { status: "user_exists" };
  }

  const signals = {
    ...buildSignupSignals(ip, deviceId),
    ...(anonymousId !== null && { anonymousId }),
  };

  try {
    const user =
      signupPlatform === undefined
        ? await createUser(email, password, utm, geo, signals)
        : await createUserWithDeferredWelcomeGrant({
            email,
            password,
            utmData: utm,
            registrationGeo: geo,
            signupPlatform,
            signals,
          });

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
