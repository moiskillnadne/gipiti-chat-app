import type { ApiKey } from "@/server/db/schema";
import {
  checkApiKeyCreateRateLimit,
  getRateLimitResetSeconds,
} from "@/server/http/rate-limit";
import { createApiKey } from "@/server/modules/api-keys/create-api-key";
import { formatDisplayKey } from "@/server/modules/api-keys/display-key";
import { getApiKeyAccess } from "@/server/modules/api-keys/get-api-key-access";
import type { PaymentAmount } from "@/server/modules/api-keys/get-api-payment-progress";
import {
  type ApiKeyInputError,
  validateApiKeyInput,
} from "@/server/modules/api-keys/validate-api-key-input";
import { authenticateCredentials } from "@/server/modules/auth/authenticate-credentials";

export type IssueApiKeyResult =
  | {
      kind: "issued";
      apiKey: ApiKey;
      /** The only place the full key leaves the module. Never log it. */
      secret: string;
      /** The owner's balance currency, for the amounts shown with the key. */
      currencyCode: string | null;
      /** What the "new API key" notice needs; the caller sends it. */
      notice: {
        email: string;
        keyName: string;
        displayKey: string;
        createdAt: Date;
      };
    }
  /** The feature flag is off for this user. */
  | { kind: "unavailable" }
  | { kind: "email_not_verified" }
  /** Less than the threshold paid in total; carries the numbers for the text. */
  | {
      kind: "purchase_required";
      paid: PaymentAmount;
      required: PaymentAmount;
    }
  | { kind: "no_balance" }
  /** The account has no password yet; it has to set one first. */
  | { kind: "password_not_set" }
  /**
   * Too many keys issued in an hour, or too many wrong passwords. The wait is
   * known only for the first.
   */
  | { kind: "rate_limited"; retryAfterSeconds: number | null }
  /** The login limits could not be checked, so the attempt is refused. */
  | { kind: "limiter_unavailable" }
  | { kind: "invalid_password" }
  | { kind: "limit_reached"; limit: number }
  | { kind: "invalid_input"; error: ApiKeyInputError }
  /** The account behind the session is gone. */
  | { kind: "user_not_found" };

/**
 * Issues a key on proof of the account password. The checks run in this
 * order, each one cheaper or more telling than the next: feature flag,
 * verified email, enough paid in total, a positive balance, the input rules,
 * that the account has a password, the creation limiter, the password
 * (through `authenticateCredentials`, so guessing it here is held back by the
 * login limits), then the key limit and the insert (refused when the account's token version changed since the password check). The caller announces the new key to the account's email (off the
 * response path), using `notice`.
 *
 * Neither the password nor the secret is logged.
 */
export const issueApiKey = async ({
  userId,
  isEnabled,
  ip,
  password,
  name,
  spendLimitMinor,
  expiresAt,
  shouldAnswerErrorsAsText,
}: {
  userId: string;
  /** The feature flag evaluated for this user by the caller. */
  isEnabled: boolean;
  /** The caller's address, or null when it is not known. */
  ip: string | null;
  password: string;
  name: string;
  spendLimitMinor: number | null;
  expiresAt: Date | null;
  shouldAnswerErrorsAsText?: boolean;
}): Promise<IssueApiKeyResult> => {
  const access = await getApiKeyAccess({ userId, isEnabled });
  if (!access?.email) {
    return { kind: "user_not_found" };
  }
  if (access.state === "disabled") {
    return { kind: "unavailable" };
  }
  if (access.state === "email_not_verified" || access.state === "no_balance") {
    return { kind: access.state };
  }
  if (access.state === "purchase_required") {
    if (!access.payments) {
      return { kind: "user_not_found" };
    }

    return { kind: "purchase_required", ...access.payments };
  }

  // Before the limiter and bcrypt: a request that cannot succeed costs neither.
  const validation = validateApiKeyInput(
    { name, spendLimitMinor, expiresAt },
    new Date()
  );
  if (!validation.isValid) {
    return { kind: "invalid_input", error: validation.error };
  }

  // Not a wrong password: no password would be right.
  if (access.isPasswordMissing) {
    return { kind: "password_not_set" };
  }

  const creationLimit = await checkApiKeyCreateRateLimit(userId);
  if (!creationLimit.success) {
    return {
      kind: "rate_limited",
      retryAfterSeconds: getRateLimitResetSeconds(creationLimit.reset),
    };
  }

  const authentication = await authenticateCredentials({
    email: access.email,
    password,
    ip,
  });
  if (authentication.status === "rate_limited") {
    return { kind: "rate_limited", retryAfterSeconds: null };
  }
  if (authentication.status === "limiter_unavailable") {
    return { kind: "limiter_unavailable" };
  }
  // The account id check is defensive: the email came from this user's row.
  if (
    authentication.status !== "authenticated" ||
    authentication.account.id !== userId
  ) {
    return { kind: "invalid_password" };
  }

  const created = await createApiKey({
    userId,
    expectedTokenVersion: authentication.account.tokenVersion,
    name,
    spendLimitMinor,
    expiresAt,
    shouldAnswerErrorsAsText,
  });
  if (created.kind === "user_not_found") {
    return { kind: "user_not_found" };
  }
  // A reset or "log out everywhere" came after the password check: the
  // password the user typed is no longer valid.
  if (created.kind === "credentials_changed") {
    return { kind: "invalid_password" };
  }
  if (created.kind !== "created") {
    return created;
  }

  return {
    kind: "issued",
    apiKey: created.apiKey,
    secret: created.secret,
    currencyCode: access.currencyCode,
    notice: {
      email: access.email,
      keyName: created.apiKey.name,
      displayKey: formatDisplayKey(created.apiKey),
      createdAt: created.apiKey.createdAt,
    },
  };
};
