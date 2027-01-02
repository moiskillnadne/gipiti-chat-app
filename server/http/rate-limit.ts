import { Ratelimit } from "@upstash/ratelimit";
import {
  PUBLIC_API_ACCOUNT_LIMIT,
  PUBLIC_API_KEY_LIMIT,
} from "@/lib/api-docs/public-api-limits";
import { toRateLimitIpKey } from "@/server/http/client-ip";
import { toSignInLimitKey } from "@/server/http/sign-in-limit-key";
import { getUpstashClient } from "@/server/integrations/redis/client";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { PASSES_PER_USER_PER_DAY } from "@/server/modules/memory/memory-config";

// POST /api/chat: requests per user per sliding window.
const CHAT_REQUEST_LIMIT = 30;
const CHAT_REQUEST_WINDOW = "1 m";

// POST /api/v1/uploads: upload starts per user per sliding window.
const UPLOAD_START_LIMIT = 60;
const UPLOAD_START_WINDOW = "10 m";

// POST /api/v1/voice-sessions: dictation starts per user per sliding window.
const VOICE_SESSION_START_LIMIT = 30;
const VOICE_SESSION_START_WINDOW = "10 m";

// POST /api/v1/voice-sessions/{id}/transcription: per user per sliding window.
const VOICE_TRANSCRIPTION_LIMIT = 30;
const VOICE_TRANSCRIPTION_WINDOW = "10 m";

// POST /api/v1/me/api-keys: keys issued per user per sliding window.
const API_KEY_CREATE_LIMIT = 10;
const API_KEY_CREATE_WINDOW = "1 h";

// POST /api/v1/chats/{chatId}/messages/{messageId}/report: reports per user per
// sliding window. Loose for a person, tight for a script.
const MESSAGE_REPORT_LIMIT = 20;
const MESSAGE_REPORT_WINDOW = "1 h";

// Public API (/api/public/v1/*): requests per key and per account per sliding
// window, and database lookups of well-formed keys that have no row, per
// client address (it bounds lookups of unknown hashes, not guessing: a key has
// about 238 bits of entropy). Revoked and expired keys are not counted: one
// address may be a hosted client that sends many users' keys.
const PUBLIC_API_WINDOW = "1 m";
const PUBLIC_API_UNKNOWN_KEY_IP_LIMIT = 100;
const PUBLIC_API_UNKNOWN_KEY_IP_WINDOW = "10 m";

// POST /api/v1/journal: analytics batches per client address. Loose, because
// mobile carriers put many visitors behind one IPv4 address.
const JOURNAL_REQUEST_LIMIT = 300;
const JOURNAL_REQUEST_WINDOW = "1 m";
// And per anonymous browser id, shared by its tabs. A batch is at most one a
// second of use; a chat turn or a tab switch costs one or two.
const JOURNAL_BROWSER_LIMIT = 60;

// POST /api/v1/app-errors: the app's error reports per client address. An SDK
// sends what piled up offline one by one, and carriers share addresses; the
// rest of a flood is not worth the free plan of the error tracker.
const APP_ERRORS_REQUEST_LIMIT = 60;
const APP_ERRORS_REQUEST_WINDOW = "1 m";

/** A new email verification code can be asked for once in this many seconds. */
export const VERIFICATION_RESEND_COOLDOWN_SECONDS = 60;

// Memory extraction (cron): model passes per user per day, paid by GIPITI.
const MEMORY_PASS_WINDOW = "1 d";

// Sign-in with Yandex ID and VK ID. Trips to a service are loose, for carriers
// with many visitors behind one address; letters and code checks are tight.
// The limits by service account hold one person who types other people's
// addresses; the daily one by mailbox holds many service accounts.
const SIGN_IN_START_IP_LIMIT = 30;
const SIGN_IN_START_WINDOW = "10 m";
// Exchanges of the mobile app's one-time code, per address. A code cannot be
// guessed; this bounds the load. Twice the start limit, so that the people
// behind one mobile carrier's address do not meet it.
const SIGN_IN_EXCHANGE_IP_LIMIT = 60;
const SIGN_IN_CODE_WINDOW = "1 h";
const SIGN_IN_CODE_SEND_EMAIL_LIMIT = 5;
const SIGN_IN_CODE_SEND_IP_LIMIT = 20;
const SIGN_IN_CODE_CHECK_EMAIL_LIMIT = 10;
const SIGN_IN_CODE_CHECK_IP_LIMIT = 30;
const SIGN_IN_CODE_DAY = "24 h";
const SIGN_IN_CODE_MAILBOX_PAUSE_SECONDS = 60;
const SERVICE_LINKED_NOTICE_DAILY_LIMIT = 5;
const SIGN_IN_CODE_SEND_ACCOUNT_DAILY_LIMIT = 10;
const SIGN_IN_CODE_CHECK_ACCOUNT_DAILY_LIMIT = 20;
const SIGN_IN_CODE_CHECK_EMAIL_DAILY_LIMIT = 20;

// Initialize rate limiters with Upstash client
let passwordResetRateLimiter: Ratelimit | null = null;
let verificationResendRateLimiter: Ratelimit | null = null;
let verificationAttemptRateLimiter: Ratelimit | null = null;
let loginPairRateLimiter: Ratelimit | null = null;
let loginIpRateLimiter: Ratelimit | null = null;
let loginEmailRateLimiter: Ratelimit | null = null;
let registerIpRateLimiter: Ratelimit | null = null;
let paymentStatusRateLimiter: Ratelimit | null = null;
let chatRequestRateLimiter: Ratelimit | null = null;
let uploadStartRateLimiter: Ratelimit | null = null;
let voiceSessionStartRateLimiter: Ratelimit | null = null;
let voiceTranscriptionRateLimiter: Ratelimit | null = null;
let integrationConnectRateLimiter: Ratelimit | null = null;
let integrationRequestRateLimiter: Ratelimit | null = null;
let apiKeyCreateRateLimiter: Ratelimit | null = null;
let messageReportRateLimiter: Ratelimit | null = null;
let publicApiKeyRateLimiter: Ratelimit | null = null;
let publicApiAccountRateLimiter: Ratelimit | null = null;
let publicApiUnknownKeyIpRateLimiter: Ratelimit | null = null;
let memoryPassRateLimiter: Ratelimit | null = null;
let journalRateLimiter: Ratelimit | null = null;
let journalBrowserRateLimiter: Ratelimit | null = null;
let appErrorsRateLimiter: Ratelimit | null = null;
let signInStartIpRateLimiter: Ratelimit | null = null;
let signInExchangeIpRateLimiter: Ratelimit | null = null;
let signInCodeSendEmailRateLimiter: Ratelimit | null = null;
let signInCodeSendIpRateLimiter: Ratelimit | null = null;
let signInCodeCheckEmailRateLimiter: Ratelimit | null = null;
let signInCodeCheckIpRateLimiter: Ratelimit | null = null;
let signInCodeSendAccountRateLimiter: Ratelimit | null = null;
let signInCodeCheckAccountRateLimiter: Ratelimit | null = null;
let signInCodeCheckEmailDailyRateLimiter: Ratelimit | null = null;
let serviceLinkedNoticeRateLimiter: Ratelimit | null = null;

const upstashClient = getUpstashClient();
if (upstashClient) {
  chatRequestRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(CHAT_REQUEST_LIMIT, CHAT_REQUEST_WINDOW),
    analytics: true,
    prefix: "ratelimit:chat",
  });

  passwordResetRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(5, "1 h"),
    analytics: true,
    prefix: "ratelimit:password-reset",
  });

  verificationResendRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.fixedWindow(
      1,
      `${VERIFICATION_RESEND_COOLDOWN_SECONDS} s`
    ),
    analytics: true,
    prefix: "ratelimit:verification-resend",
  });

  // Checks of an email verification code per address. A code already dies
  // after 5 checks, but a new code can be requested every minute; this caps
  // how many guesses an hour of that buys.
  verificationAttemptRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(10, "1 h"),
    analytics: true,
    prefix: "ratelimit:verification-attempt",
  });

  // Login attempts for one account from one address. Reset by a successful
  // login, so only a run of wrong passwords reaches the limit.
  loginPairRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(10, "15 m"),
    analytics: true,
    prefix: "ratelimit:login-pair",
  });

  // Failed logins from one address, across all accounts (password spraying).
  loginIpRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(60, "15 m"),
    analytics: true,
    prefix: "ratelimit:login-ip",
  });

  // Failed logins for one account, from any address. Past it every attempt
  // on the account is slowed down, never refused: refusing would let anyone
  // lock a user out by guessing wrong on purpose.
  loginEmailRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(50, "1 h"),
    analytics: true,
    prefix: "ratelimit:login-email",
  });

  // Sign-ups from one address. Loose on purpose: mobile carriers put many
  // people behind one IPv4 address.
  registerIpRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(20, "1 h"),
    analytics: true,
    prefix: "ratelimit:register-ip",
  });

  paymentStatusRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(120, "1 m"),
    analytics: true,
    prefix: "ratelimit:payment-status",
  });

  uploadStartRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(UPLOAD_START_LIMIT, UPLOAD_START_WINDOW),
    analytics: true,
    prefix: "ratelimit:upload-start",
  });

  voiceSessionStartRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      VOICE_SESSION_START_LIMIT,
      VOICE_SESSION_START_WINDOW
    ),
    analytics: true,
    prefix: "ratelimit:voice-session-start",
  });

  voiceTranscriptionRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      VOICE_TRANSCRIPTION_LIMIT,
      VOICE_TRANSCRIPTION_WINDOW
    ),
    analytics: true,
    prefix: "ratelimit:voice-transcription",
  });

  integrationConnectRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(20, "1 h"),
    analytics: true,
    prefix: "ratelimit:integration-connect",
  });

  integrationRequestRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(10, "24 h"),
    analytics: true,
    prefix: "ratelimit:integration-request",
  });

  apiKeyCreateRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      API_KEY_CREATE_LIMIT,
      API_KEY_CREATE_WINDOW
    ),
    analytics: true,
    prefix: "ratelimit:api-key-create",
  });

  messageReportRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      MESSAGE_REPORT_LIMIT,
      MESSAGE_REPORT_WINDOW
    ),
    analytics: true,
    prefix: "ratelimit:message-report",
  });

  publicApiKeyRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(PUBLIC_API_KEY_LIMIT, PUBLIC_API_WINDOW),
    analytics: true,
    prefix: "ratelimit:public-api-key",
  });

  publicApiAccountRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      PUBLIC_API_ACCOUNT_LIMIT,
      PUBLIC_API_WINDOW
    ),
    analytics: true,
    prefix: "ratelimit:public-api-account",
  });

  // Well-formed keys from one address that have no row. Once spent, that
  // address is refused before the next key lookup, whatever key it brings:
  // the limiter bounds database lookups of unknown hashes. The prefix keeps
  // its old name so the counters carry over a deploy.
  publicApiUnknownKeyIpRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      PUBLIC_API_UNKNOWN_KEY_IP_LIMIT,
      PUBLIC_API_UNKNOWN_KEY_IP_WINDOW
    ),
    analytics: true,
    prefix: "ratelimit:public-api-bad-key-ip",
  });

  appErrorsRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      APP_ERRORS_REQUEST_LIMIT,
      APP_ERRORS_REQUEST_WINDOW
    ),
    prefix: "ratelimit:app-errors",
  });

  // No `analytics`: it would add Redis commands to every page's events.
  journalRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      JOURNAL_REQUEST_LIMIT,
      JOURNAL_REQUEST_WINDOW
    ),
    prefix: "ratelimit:journal",
  });

  journalBrowserRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      JOURNAL_BROWSER_LIMIT,
      JOURNAL_REQUEST_WINDOW
    ),
    prefix: "ratelimit:journal-browser",
  });

  memoryPassRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.fixedWindow(PASSES_PER_USER_PER_DAY, MEMORY_PASS_WINDOW),
    analytics: true,
    prefix: "ratelimit:memory-pass",
  });

  signInStartIpRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      SIGN_IN_START_IP_LIMIT,
      SIGN_IN_START_WINDOW
    ),
    prefix: "ratelimit:signin-start-ip",
  });
  signInExchangeIpRateLimiter = new Ratelimit({
    redis: upstashClient,
    limiter: Ratelimit.slidingWindow(
      SIGN_IN_EXCHANGE_IP_LIMIT,
      SIGN_IN_START_WINDOW
    ),
    prefix: "ratelimit:signin-exchange-ip",
  });

  // No `analytics` here: its statistics keep the keys without any expiry.
  const createSignInCodeLimiter = (
    limit: number,
    prefix: string,
    window:
      | typeof SIGN_IN_CODE_WINDOW
      | typeof SIGN_IN_CODE_DAY = SIGN_IN_CODE_WINDOW
  ): Ratelimit =>
    new Ratelimit({
      redis: upstashClient,
      limiter: Ratelimit.slidingWindow(limit, window),
      prefix,
    });
  signInCodeSendEmailRateLimiter = createSignInCodeLimiter(
    SIGN_IN_CODE_SEND_EMAIL_LIMIT,
    "ratelimit:signin-code-send-email"
  );
  signInCodeSendIpRateLimiter = createSignInCodeLimiter(
    SIGN_IN_CODE_SEND_IP_LIMIT,
    "ratelimit:signin-code-send-ip"
  );
  signInCodeCheckEmailRateLimiter = createSignInCodeLimiter(
    SIGN_IN_CODE_CHECK_EMAIL_LIMIT,
    "ratelimit:signin-code-check-email"
  );
  signInCodeCheckIpRateLimiter = createSignInCodeLimiter(
    SIGN_IN_CODE_CHECK_IP_LIMIT,
    "ratelimit:signin-code-check-ip"
  );
  signInCodeSendAccountRateLimiter = createSignInCodeLimiter(
    SIGN_IN_CODE_SEND_ACCOUNT_DAILY_LIMIT,
    "ratelimit:signin-code-send-account",
    SIGN_IN_CODE_DAY
  );
  signInCodeCheckAccountRateLimiter = createSignInCodeLimiter(
    SIGN_IN_CODE_CHECK_ACCOUNT_DAILY_LIMIT,
    "ratelimit:signin-code-check-account",
    SIGN_IN_CODE_DAY
  );
  signInCodeCheckEmailDailyRateLimiter = createSignInCodeLimiter(
    SIGN_IN_CODE_CHECK_EMAIL_DAILY_LIMIT,
    "ratelimit:signin-code-check-email-day",
    SIGN_IN_CODE_DAY
  );
  serviceLinkedNoticeRateLimiter = createSignInCodeLimiter(
    SERVICE_LINKED_NOTICE_DAILY_LIMIT,
    "ratelimit:signin-link-notice",
    SIGN_IN_CODE_DAY
  );
}

/**
 * True when the limiters below are backed by Upstash. When false nothing is
 * rate limited: fail-open checks let every request through, and fail-closed
 * checks refuse every request in production (see `LimiterPolicy`).
 */
export const isRateLimitingEnabled = (): boolean => upstashClient !== null;

let hasWarnedRateLimitingDisabled = false;

/**
 * Log, once per server instance, that requests are not being rate limited.
 * Called from every check so the gap shows up in the logs on first use
 * without a line per request.
 */
const warnRateLimitingDisabledOnce = (): void => {
  if (hasWarnedRateLimitingDisabled) {
    return;
  }
  hasWarnedRateLimitingDisabled = true;
  console.warn(
    "[RateLimit] Rate limiting is DISABLED: no Upstash REST client. " +
      "Set KV_REST_API_URL and KV_REST_API_TOKEN (or an https:// REDIS_URL " +
      "with REDIS_TOKEN). Chat, payment status and upload start requests are not rate " +
      "limited. Password reset, verification resend, verification code " +
      "checks, login and sign-up are not rate limited either, except in " +
      "production, where they are refused."
  );
};

export type RateLimitResult = {
  success: boolean;
  remaining?: number;
  reset?: number;
  /**
   * True when the request was refused because the limiter itself could not be
   * asked (no Upstash client, or the check threw), not because a limit was
   * hit. Only fail-closed limiters in production ever set it.
   */
  isUnavailable?: boolean;
};

/**
 * What a limiter answers when it cannot be checked.
 *
 * `fail-open` lets the request through: a broken limiter must not take the
 * chat or a payment page down. `fail-closed` refuses it, for the auth flows
 * where an attacker gains from the limiter being off (code and password
 * guessing, mail flooding). Refusing applies in production only: previews and
 * local runs often have no Upstash.
 */
type LimiterPolicy = "fail-open" | "fail-closed";

const PRODUCTION_ENVIRONMENT = "production";

const resultWhenUnavailable = (policy: LimiterPolicy): RateLimitResult => {
  const isProduction = process.env.VERCEL_ENV === PRODUCTION_ENVIRONMENT;

  return policy === "fail-closed" && isProduction
    ? { success: false, isUnavailable: true }
    : { success: true };
};

const checkLimit = async ({
  limiter,
  key,
  policy,
  label,
}: {
  limiter: Ratelimit | null;
  key: string;
  policy: LimiterPolicy;
  label: string;
}): Promise<RateLimitResult> => {
  if (!limiter) {
    warnRateLimitingDisabledOnce();
    return resultWhenUnavailable(policy);
  }

  try {
    const { success, remaining, reset } = await limiter.limit(key);

    return { success, remaining, reset };
  } catch (error) {
    // Never the error itself: Upstash quotes the key, which holds an address.
    console.error(
      `[RateLimit] The ${label} check failed:`,
      describeErrorSafely(error)
    );
    return resultWhenUnavailable(policy);
  }
};

/**
 * Check if a password reset request is rate limited. Refuses in production
 * when the limiter cannot be checked.
 * @param email The email address requesting password reset
 */
export const checkPasswordResetRateLimit = (
  email: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: passwordResetRateLimiter,
    key: email.toLowerCase(),
    policy: "fail-closed",
    label: "password reset",
  });

/**
 * Get remaining time until rate limit resets (in minutes)
 * @param resetTimestamp Unix timestamp when rate limit resets
 * @returns Minutes until reset
 */
export function getRateLimitResetMinutes(resetTimestamp?: number): number {
  if (!resetTimestamp) {
    return 0;
  }
  const now = Date.now();
  const diff = resetTimestamp - now;
  return Math.ceil(diff / 1000 / 60);
}

/**
 * Check if a verification resend request is rate limited. Refuses in
 * production when the limiter cannot be checked.
 * @param email The email address requesting verification resend
 */
export const checkVerificationResendRateLimit = (
  email: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: verificationResendRateLimiter,
    key: email.toLowerCase(),
    policy: "fail-closed",
    label: "verification resend",
  });

/**
 * Check if a verification code check is rate limited. Refuses in production
 * when the limiter cannot be checked.
 * @param email The email address whose code is being checked
 */
export const checkVerificationAttemptRateLimit = (
  email: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: verificationAttemptRateLimiter,
    key: email.toLowerCase(),
    policy: "fail-closed",
    label: "verification attempt",
  });

/**
 * Get remaining time until rate limit resets (in seconds)
 * @param resetTimestamp Unix timestamp when rate limit resets
 * @returns Seconds until reset
 */
export function getRateLimitResetSeconds(resetTimestamp?: number): number {
  if (!resetTimestamp) {
    return 0;
  }
  const now = Date.now();
  const diff = resetTimestamp - now;
  return Math.ceil(diff / 1000);
}

/**
 * Like `checkLimit`, but only looks: no attempt is counted.
 */
const peekLimit = async ({
  limiter,
  key,
  policy,
  label,
}: {
  limiter: Ratelimit | null;
  key: string;
  policy: LimiterPolicy;
  label: string;
}): Promise<RateLimitResult> => {
  if (!limiter) {
    warnRateLimitingDisabledOnce();
    return resultWhenUnavailable(policy);
  }

  try {
    const { remaining, reset } = await limiter.getRemaining(key);

    return { success: remaining > 0, remaining, reset };
  } catch (error) {
    // Never the error itself: Upstash quotes the key, which holds an address.
    console.error(
      `[RateLimit] The ${label} check failed:`,
      describeErrorSafely(error)
    );
    return resultWhenUnavailable(policy);
  }
};

const VERCEL_ENVIRONMENTS_WITH_SIGN_IN_LIMITS = ["production", "preview"];

/**
 * The login and sign-up limits apply only on deployed environments. Locally
 * and in CI the e2e suite signs in with wrong passwords on purpose, many times
 * from one address, and would lock its own test account out.
 */
const areSignInLimitsEnforced = (): boolean =>
  VERCEL_ENVIRONMENTS_WITH_SIGN_IN_LIMITS.includes(
    process.env.VERCEL_ENV ?? ""
  );

const UNKNOWN_IP_KEY = "unknown";

export type LoginIdentity = {
  /** The email as typed on the form. */
  email: string;
  /** From `getClientIp`; null when the platform reported no address. */
  ip: string | null;
};

export type LoginAttemptDecision = {
  isAllowed: boolean;
  /** Refused because a limiter could not be checked, not because of a limit. */
  isUnavailable: boolean;
  /** The account is under a slow guessing attack: answer, but slowly. */
  shouldDelay: boolean;
};

const loginKeysOf = ({
  email,
  ip,
}: LoginIdentity): {
  emailKey: string;
  ipKey: string | null;
  pairKey: string;
} => {
  const emailKey = email.trim().toLowerCase();
  const ipKey = ip ? toRateLimitIpKey(ip) : null;

  return { emailKey, ipKey, pairKey: `${emailKey}|${ipKey ?? UNKNOWN_IP_KEY}` };
};

/**
 * Decide whether a login attempt may check the password, and count it.
 *
 * Three limits (numbers next to the limiters above):
 * - account + address: counted here, before the password is checked, so a
 *   burst of parallel guesses cannot all slip past it; a successful login
 *   resets it (`recordSuccessfulLogin`);
 * - address: only failures count (`recordFailedLogin`), so many people
 *   behind one address signing in normally never reach it;
 * - account: only failures count; past it the attempt is delayed, not refused.
 *
 * The first two refuse in production when the limiter cannot be checked.
 */
export const beginLoginAttempt = async (
  identity: LoginIdentity
): Promise<LoginAttemptDecision> => {
  if (!areSignInLimitsEnforced()) {
    return { isAllowed: true, isUnavailable: false, shouldDelay: false };
  }

  const { emailKey, ipKey, pairKey } = loginKeysOf(identity);
  const [pairLimit, ipLimit, emailLimit] = await Promise.all([
    checkLimit({
      limiter: loginPairRateLimiter,
      key: pairKey,
      policy: "fail-closed",
      label: "login (account and address)",
    }),
    ipKey
      ? peekLimit({
          limiter: loginIpRateLimiter,
          key: ipKey,
          policy: "fail-closed",
          label: "login (address)",
        })
      : Promise.resolve<RateLimitResult>({ success: true }),
    peekLimit({
      limiter: loginEmailRateLimiter,
      key: emailKey,
      policy: "fail-open",
      label: "login (account)",
    }),
  ]);

  return {
    isAllowed: pairLimit.success && ipLimit.success,
    isUnavailable: Boolean(pairLimit.isUnavailable || ipLimit.isUnavailable),
    shouldDelay: !emailLimit.success,
  };
};

/**
 * Count a wrong password (or an unknown account) against the address and the
 * account. Never throws: a limiter failure must not turn a wrong password
 * into a server error.
 */
export const recordFailedLogin = async (
  identity: LoginIdentity
): Promise<void> => {
  if (!areSignInLimitsEnforced()) {
    return;
  }

  const { emailKey, ipKey } = loginKeysOf(identity);

  await Promise.all([
    ipKey
      ? checkLimit({
          limiter: loginIpRateLimiter,
          key: ipKey,
          policy: "fail-open",
          label: "failed login (address)",
        })
      : Promise.resolve(),
    checkLimit({
      limiter: loginEmailRateLimiter,
      key: emailKey,
      policy: "fail-open",
      label: "failed login (account)",
    }),
  ]);
};

/**
 * Give the account + address limit back after a successful login, so signing
 * in normally never adds up to a block. Never throws.
 */
export const recordSuccessfulLogin = async (
  identity: LoginIdentity
): Promise<void> => {
  if (!(areSignInLimitsEnforced() && loginPairRateLimiter)) {
    return;
  }

  try {
    await loginPairRateLimiter.resetUsedTokens(loginKeysOf(identity).pairKey);
  } catch (error) {
    console.error(
      "[RateLimit] Resetting the login limit failed:",
      describeErrorSafely(error)
    );
  }
};

/**
 * Check if a sign-up from this address is rate limited. Refuses in production
 * when the limiter cannot be checked. Without an address there is nothing to
 * key on, and the sign-up is allowed.
 * @param ip From `getClientIp`
 */
export const checkRegisterRateLimit = (
  ip: string | null
): Promise<RateLimitResult> => {
  if (!(areSignInLimitsEnforced() && ip)) {
    return Promise.resolve({ success: true });
  }

  return checkLimit({
    limiter: registerIpRateLimiter,
    key: toRateLimitIpKey(ip),
    policy: "fail-closed",
    label: "sign-up",
  });
};

/**
 * Check if a payment status request is rate limited. The request is allowed
 * when the limiter cannot be checked.
 * @param identifier The IP address or user ID checking payment status
 */
export const checkPaymentStatusRateLimit = (
  identifier: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: paymentStatusRateLimiter,
    key: identifier,
    policy: "fail-open",
    label: "payment status",
  });

/**
 * Check if a user's POST /api/chat request is rate limited. The request is
 * allowed when the limiter cannot be checked.
 * @param userId The authenticated user sending the message
 */
export const checkChatRateLimit = (userId: string): Promise<RateLimitResult> =>
  checkLimit({
    limiter: chatRequestRateLimiter,
    key: userId,
    policy: "fail-open",
    label: "chat",
  });

/**
 * Check if a user's POST /api/v1/uploads request is rate limited. The request
 * is allowed when the limiter cannot be checked.
 * @param userId The authenticated user asking to upload a file
 */
export const checkUploadStartRateLimit = (
  userId: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: uploadStartRateLimiter,
    key: userId,
    policy: "fail-open",
    label: "upload start",
  });

/**
 * Check if a user's reports on answers are rate limited. Allowed when the
 * limiter cannot be checked: a report must not be lost to a broken limiter.
 * @param userId The authenticated user reporting an answer
 */
export const checkMessageReportRateLimit = (
  userId: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: messageReportRateLimiter,
    key: userId,
    policy: "fail-open",
    label: "message report",
  });

/**
 * Check if a user's attempts to connect a service are rate limited: each may
 * register a client at the service. Allowed when the limiter cannot be checked.
 * @param userId The authenticated user asking to connect a service
 */
export const checkIntegrationConnectRateLimit = (
  userId: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: integrationConnectRateLimiter,
    key: userId,
    policy: "fail-open",
    label: "integration connect",
  });

/**
 * Check if a user's requests for a missing service are rate limited: each may
 * add a row. Allowed when the limiter cannot be checked.
 * @param userId The authenticated user asking for a service
 */
export const checkIntegrationRequestRateLimit = (
  userId: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: integrationRequestRateLimiter,
    key: userId,
    policy: "fail-open",
    label: "integration request",
  });

/**
 * Check if a user's POST /api/v1/me/api-keys request is rate limited. The
 * request is allowed when the limiter cannot be checked: the password the
 * request must carry has its own fail-closed login limits.
 * @param userId The authenticated user asking for a new API key
 */
export const checkApiKeyCreateRateLimit = (
  userId: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: apiKeyCreateRateLimiter,
    key: userId,
    policy: "fail-open",
    label: "api key create",
  });

/**
 * Check if a user's POST /api/v1/voice-sessions request is rate limited. The
 * request is allowed when the limiter cannot be checked.
 * @param userId The authenticated user asking to start a dictation
 */
export const checkVoiceSessionStartRateLimit = (
  userId: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: voiceSessionStartRateLimiter,
    key: userId,
    policy: "fail-open",
    label: "voice session start",
  });

/**
 * Check if a user's recordings sent for transcription are rate limited. The
 * request is allowed when the limiter cannot be checked.
 * @param userId The authenticated user sending the recording
 */
export const checkVoiceTranscriptionRateLimit = (
  userId: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: voiceTranscriptionRateLimiter,
    key: userId,
    policy: "fail-open",
    label: "voice transcription",
  });

/**
 * Check if a public API key has used up its requests for the window. Allowed
 * when the limiter cannot be checked: the money is protected by the budget
 * check, not by this limit.
 * @param apiKeyId The id of the key (never the key itself)
 */
export const checkPublicApiKeyRateLimit = (
  apiKeyId: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: publicApiKeyRateLimiter,
    key: apiKeyId,
    policy: "fail-open",
    label: "public api key",
  });

/**
 * Check if an account has used up its public API requests for the window,
 * across all its keys. Allowed when the limiter cannot be checked.
 * @param userId The owner of the key
 */
export const checkPublicApiAccountRateLimit = (
  userId: string
): Promise<RateLimitResult> =>
  checkLimit({
    limiter: publicApiAccountRateLimiter,
    key: userId,
    policy: "fail-open",
    label: "public api account",
  });

/**
 * Whether a client address has already sent too many well-formed keys that
 * have no row and so is refused before the next key lookup. Only looks: nothing is
 * counted (see `recordPublicApiUnknownKeyAttempt`). Allowed when the limiter
 * cannot be checked.
 * @param ip A valid IP address, as returned by `getClientIp`
 */
export const checkPublicApiUnknownKeyIpLimit = (
  ip: string
): Promise<RateLimitResult> =>
  peekLimit({
    limiter: publicApiUnknownKeyIpRateLimiter,
    key: toRateLimitIpKey(ip),
    policy: "fail-open",
    label: "public api unknown key",
  });

/**
 * Counts one request with an unknown key (no row) against its client address. Never
 * throws; a limiter that cannot be reached counts nothing.
 * @param ip A valid IP address, as returned by `getClientIp`
 */
export const recordPublicApiUnknownKeyAttempt = async (
  ip: string
): Promise<void> => {
  await checkLimit({
    limiter: publicApiUnknownKeyIpRateLimiter,
    key: toRateLimitIpKey(ip),
    policy: "fail-open",
    label: "public api unknown key",
  });
};

export type MemoryPassLimit =
  | { status: "allowed" }
  /** The day's passes are used up until `resetAt` (ms). */
  | { status: "limited"; resetAt: number }
  | { status: "unavailable" };

/**
 * Counts one memory extraction pass of a user. Refuses in production when the
 * limiter cannot be checked: nobody waits for a pass and GIPITI pays for it.
 * @param userId The owner of the memory
 */
export const checkMemoryPassRateLimit = async (
  userId: string
): Promise<MemoryPassLimit> => {
  const { success, isUnavailable, reset } = await checkLimit({
    limiter: memoryPassRateLimiter,
    key: userId,
    policy: "fail-closed",
    label: "memory pass",
  });
  if (success) {
    return { status: "allowed" };
  }
  return isUnavailable || reset === undefined
    ? { status: "unavailable" }
    : { status: "limited", resetAt: reset };
};

/**
 * Check if a batch of analytics events is rate limited. Lets it through when
 * the limiter cannot be checked, and when the address is unknown.
 * @param ip From `getClientIp`
 */
export const checkJournalRateLimit = (
  ip: string | null
): Promise<RateLimitResult> =>
  ip === null
    ? Promise.resolve({ success: true })
    : checkLimit({
        limiter: journalRateLimiter,
        key: toRateLimitIpKey(ip),
        policy: "fail-open",
        label: "journal",
      });

/**
 * The second limit on analytics batches, per browser. Fail-open, and passes a
 * signed-in caller with no cookie: the address limit still holds them.
 * @param anonymousId The `gipiti_aid` cookie
 */
export const checkJournalBrowserRateLimit = (
  anonymousId: string | null
): Promise<RateLimitResult> =>
  anonymousId === null
    ? Promise.resolve({ success: true })
    : checkLimit({
        limiter: journalBrowserRateLimiter,
        key: anonymousId,
        policy: "fail-open",
        label: "journal (browser)",
      });

/**
 * Check if error reports of the app from this address are rate limited. Lets
 * them through when the limiter cannot be checked and when the address is
 * unknown: a crash must not be lost to a broken limiter.
 * @param ip From `getClientIp`
 */
export const checkAppErrorsRateLimit = (
  ip: string | null
): Promise<RateLimitResult> =>
  ip === null
    ? Promise.resolve({ success: true })
    : checkLimit({
        limiter: appErrorsRateLimiter,
        key: toRateLimitIpKey(ip),
        policy: "fail-open",
        label: "app errors",
      });

/**
 * Check if trips to a sign-in service from this address are rate limited. The
 * request is allowed when the limiter cannot be checked: a trip only writes a
 * short-lived row.
 * @param ip From `getClientIp`
 */
export const checkSignInStartRateLimit = (
  ip: string | null
): Promise<RateLimitResult> =>
  ip === null
    ? Promise.resolve({ success: true })
    : checkLimit({
        limiter: signInStartIpRateLimiter,
        key: toSignInLimitKey(toRateLimitIpKey(ip)),
        policy: "fail-open",
        label: "sign-in start",
      });

type SignInCodeLimit = {
  limiter: Ratelimit | null;
  /** Null: there is nothing to key on, and this limit is passed over. */
  key: string | null;
  label: string;
};

/**
 * Fail-closed limits, one after another: the first that refuses answers, and
 * the later ones are not counted.
 */
const checkSignInCodeLimits = async (
  limits: SignInCodeLimit[]
): Promise<RateLimitResult> => {
  for (const { limiter, key, label } of limits) {
    if (key === null) {
      continue;
    }
    const result = await checkLimit({
      limiter,
      key: toSignInLimitKey(key),
      policy: "fail-closed",
      label,
    });
    if (!result.success) {
      return result;
    }
  }

  return { success: true };
};

/** Who asks for letters and tries codes: an address and a service account. */
export type SignInCodeSender = {
  ip: string | null;
  /** `<provider>:<id at the provider>`; null for a first password. */
  serviceAccount: string | null;
};

/**
 * Check if this sender may have one more sign-in code mailed, whatever the
 * mailbox. Refuses in production when the limiter cannot be checked.
 */
export const checkSignInCodeSendRateLimit = ({
  ip,
  serviceAccount,
}: SignInCodeSender): Promise<RateLimitResult> =>
  checkSignInCodeLimits([
    {
      limiter: signInCodeSendIpRateLimiter,
      key: ip === null ? null : toRateLimitIpKey(ip),
      label: "sign-in code send (address)",
    },
    {
      limiter: signInCodeSendAccountRateLimiter,
      key: serviceAccount,
      label: "sign-in code send (service account)",
    },
  ]);

/**
 * What a mailbox's codes are counted under. A first password is asked for only
 * by a signed-in caller, so the anonymous sign-in cannot use up its limit.
 */
export type SignInCodePurpose = "sign-in" | "first-password";

const toMailboxKey = (email: string, purpose: SignInCodePurpose): string =>
  purpose === "sign-in"
    ? email.toLowerCase()
    : `${purpose}:${email.toLowerCase()}`;

/**
 * Takes the mailbox's minute: one letter a minute, whichever attempt or browser
 * asks. A key with a lifetime, not a limiter: every window of the library lets
 * two letters through close together at its edge. Fails closed.
 */
export const takeSignInCodeMailboxPause = async (
  email: string,
  purpose: SignInCodePurpose = "sign-in"
): Promise<RateLimitResult & { waitSeconds?: number }> => {
  if (!upstashClient) {
    warnRateLimitingDisabledOnce();
    return resultWhenUnavailable("fail-closed");
  }

  try {
    const key = `ratelimit:signin-code-pause:${toSignInLimitKey(toMailboxKey(email, purpose))}`;
    const taken = await upstashClient.set(key, 1, {
      nx: true,
      ex: SIGN_IN_CODE_MAILBOX_PAUSE_SECONDS,
    });
    if (taken !== null) {
      return { success: true };
    }
    const left = await upstashClient.ttl(key);

    return {
      success: false,
      waitSeconds: left > 0 ? left : SIGN_IN_CODE_MAILBOX_PAUSE_SECONDS,
    };
  } catch (error) {
    // Never the error itself, as in `checkLimit`.
    console.error(
      "[RateLimit] The sign-in code pause check failed:",
      describeErrorSafely(error)
    );
    return resultWhenUnavailable("fail-closed");
  }
};

/**
 * Check if this mailbox may get one more letter, so that nobody can flood it.
 * Call it only once a letter is about to leave.
 */
export const checkSignInCodeMailboxSendRateLimit = (
  email: string,
  purpose: SignInCodePurpose = "sign-in"
): Promise<RateLimitResult> =>
  checkSignInCodeLimits([
    {
      limiter: signInCodeSendEmailRateLimiter,
      key: toMailboxKey(email, purpose),
      label: "sign-in code send (email)",
    },
  ]);

/**
 * Whether this mailbox has room for one more letter; counts nothing. For a
 * caller that counts with `checkSignInCodeMailboxSendRateLimit` only once the
 * letter has left. Refuses in production when it cannot be checked.
 */
export const peekSignInCodeMailboxSendRateLimit = (
  email: string,
  purpose: SignInCodePurpose = "sign-in"
): Promise<RateLimitResult> =>
  peekLimit({
    limiter: signInCodeSendEmailRateLimiter,
    key: toSignInLimitKey(toMailboxKey(email, purpose)),
    policy: "fail-closed",
    label: "sign-in code send (email)",
  });

/**
 * Check if this sender may try one more code. A new code resets the code's own
 * counter, not this one. Refuses in production when it cannot be checked.
 */
export const checkSignInCodeGuessRateLimit = ({
  ip,
  serviceAccount,
}: SignInCodeSender): Promise<RateLimitResult> =>
  checkSignInCodeLimits([
    {
      limiter: signInCodeCheckIpRateLimiter,
      key: ip === null ? null : toRateLimitIpKey(ip),
      label: "sign-in code check (address)",
    },
    {
      limiter: signInCodeCheckAccountRateLimiter,
      key: serviceAccount,
      label: "sign-in code check (service account)",
    },
  ]);

/**
 * Check if a code of this mailbox may be tried once more, within the hour and
 * within the day. `email` is the address the code was mailed to.
 */
export const checkSignInCodeMailboxGuessRateLimit = (
  email: string,
  purpose: SignInCodePurpose = "sign-in"
): Promise<RateLimitResult> =>
  checkSignInCodeLimits([
    {
      limiter: signInCodeCheckEmailRateLimiter,
      key: toMailboxKey(email, purpose),
      label: "sign-in code check (email)",
    },
    {
      limiter: signInCodeCheckEmailDailyRateLimiter,
      key: toMailboxKey(email, purpose),
      label: "sign-in code check (email, day)",
    },
  ]);

/**
 * Check if this mailbox may get one more letter about a way in added to its
 * account, so that linking and unlinking in a loop cannot flood it. Fails
 * closed: the letter is left out, never the link.
 */
export const checkServiceLinkedNoticeRateLimit = (
  email: string
): Promise<RateLimitResult> =>
  checkSignInCodeLimits([
    {
      limiter: serviceLinkedNoticeRateLimiter,
      key: email.toLowerCase(),
      label: "sign-in link notice",
    },
  ]);

/**
 * Check if an exchange of the mobile app's one-time code is rate limited.
 * Refuses in production when the limiter cannot be checked. Without an address
 * there is nothing to key on, and the exchange is allowed.
 * @param ip From `getClientIp`
 */
export const checkSignInExchangeRateLimit = (
  ip: string | null
): Promise<RateLimitResult> =>
  ip
    ? checkLimit({
        limiter: signInExchangeIpRateLimiter,
        key: toSignInLimitKey(toRateLimitIpKey(ip)),
        policy: "fail-closed",
        label: "sign-in exchange",
      })
    : Promise.resolve({ success: true });
