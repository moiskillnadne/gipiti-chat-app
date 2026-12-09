import {
  checkPublicApiAccountRateLimit,
  checkPublicApiKeyRateLimit,
  checkPublicApiUnknownKeyIpLimit,
  getRateLimitResetSeconds,
  type RateLimitResult,
  recordPublicApiUnknownKeyAttempt,
} from "@/server/http/rate-limit";
import type { GatewayCatalog } from "@/server/integrations/ai-gateway/parse-catalog";
import { getApiPaymentProgress } from "@/server/modules/api-keys/get-api-payment-progress";
import {
  type ApiKeyAuthentication,
  type ApiKeyRefusal,
  type AuthenticatedApiKey,
  authenticateApiKey,
  countsAgainstLookupBudget,
  type LookupPermission,
} from "@/server/modules/public-api/authenticate-key";
import { sharedDeadKeyCache } from "@/server/modules/public-api/dead-key-cache";
import {
  buildPublicApiErrorResponse,
  type PublicApiErrorCode,
} from "@/server/modules/public-api/errors";
import { buildPurchaseRequiredText } from "@/server/modules/public-api/purchase-required-message";
import { recordApiKeyUse } from "@/server/modules/public-api/record-key-use";
import {
  API_DISABLED_TEXT,
  type BilingualText,
  buildRevokedKeyText,
  EMAIL_NOT_VERIFIED_TEXT,
  EXPIRED_KEY_TEXT,
  toErrorMessage,
} from "@/server/modules/public-api/refusal-texts";

export type PublicApiRequestDeps = {
  /** The feature flag for the key's owner (evaluated by the route). */
  isEnabledForUser: (userId: string) => Promise<boolean>;
  /** The caller's address as the platform reported it; null when unknown. */
  clientIp: string | null;
  /** Runs work after the response is sent (the route passes Next's `after`). */
  runAfterResponse: (task: () => Promise<void>) => void;
  /** Test seams. */
  getCatalog?: () => Promise<GatewayCatalog | null>;
  now?: () => Date;
};

const ERROR_CODE_BY_REFUSAL: Record<ApiKeyRefusal, PublicApiErrorCode> = {
  missing: "invalid_api_key",
  malformed: "invalid_api_key",
  unknown: "invalid_api_key",
  revoked: "api_key_revoked",
  expired: "api_key_expired",
  disabled: "api_disabled",
  email_not_verified: "email_not_verified",
};

const rateLimitedResponse = (limit: RateLimitResult): Response =>
  buildPublicApiErrorResponse("rate_limit_exceeded", {
    retryAfterSeconds: getRateLimitResetSeconds(limit.reset),
  });

/**
 * The per-address budget of key lookups, only looked at (a lookup that finds
 * a working key costs nothing). No known address, no limiting.
 */
const checkLookupBudget = async (
  clientIp: string | null
): Promise<LookupPermission> => {
  if (!clientIp) {
    return { isAllowed: true };
  }
  const budget = await checkPublicApiUnknownKeyIpLimit(clientIp);

  return budget.success
    ? { isAllowed: true }
    : {
        isAllowed: false,
        retryAfterSeconds: getRateLimitResetSeconds(budget.reset),
      };
};

const scheduleKeyUse = (
  runAfterResponse: PublicApiRequestDeps["runAfterResponse"],
  keyId: string,
  now: Date
): void => {
  try {
    runAfterResponse(() => recordApiKeyUse(keyId, now));
  } catch (error) {
    // `after()` throws outside a request scope; the touch is a courtesy.
    console.error("[public-api] could not schedule the key use", {
      apiKeyId: keyId,
      error: error instanceof Error ? error.name : "unknown error",
    });
  }
};

/**
 * What the handler needs to decide whether a refusal becomes a model answer:
 * the code, the key's option (always false when the key is not known) and the
 * specific text the response carries (null: the table's own text).
 */
export type PublicRequestRefusal = {
  code: PublicApiErrorCode;
  shouldAnswerAsText: boolean;
  text: BilingualText | null;
};

/** Whose key a request carries, once a key row was found. */
export type KnownKey = { apiKeyId: string; userId: string };

export type PublicRequestAuthentication =
  | { kind: "authenticated"; apiKey: AuthenticatedApiKey; userId: string }
  | { kind: "refused"; response: Response; refusal: PublicRequestRefusal };

/** A refusal with no specific text and no option: ours to answer as an error. */
const plainRefusal = (
  code: PublicApiErrorCode,
  response: Response
): PublicRequestAuthentication => ({
  kind: "refused",
  response,
  refusal: { code, shouldAnswerAsText: false, text: null },
});

const readKnownKeyText = (
  authentication: Extract<
    ApiKeyAuthentication,
    { shouldAnswerErrorsAsText: boolean }
  >
): BilingualText => {
  switch (authentication.kind) {
    case "revoked":
      return buildRevokedKeyText(authentication.revokedReason);
    case "expired":
      return EXPIRED_KEY_TEXT;
    case "disabled":
      return API_DISABLED_TEXT;
    default:
      return EMAIL_NOT_VERIFIED_TEXT;
  }
};

/**
 * The front part every public endpoint shares: the key's shape, the address's
 * budget of key lookups (only for a well-formed key, right before the lookup
 * by hash; only `unknown` keys spend it), the key itself, the per-key and
 * per-account limits, the payment threshold, and the touch of `last_used_at`.
 * Every refusal is a ready OpenAI-format response. `onKeyKnown` is called as
 * soon as a key row is known, also when that key is then refused (revoked,
 * expired, disabled, unverified email, a limit, the payment threshold), so
 * the request log can name it. The key and the `Authorization` header never
 * reach a log or a message. A database failure throws; the caller maps it to
 * a 500.
 */
export const authenticatePublicRequest = async (
  request: Request,
  deps: Pick<
    PublicApiRequestDeps,
    "isEnabledForUser" | "clientIp" | "runAfterResponse"
  > & {
    /**
     * Whether the account must have paid the threshold (default true). Off
     * for the model list, which costs nothing and which clients read before
     * they chat.
     */
    shouldCheckPayments?: boolean;
  },
  now: Date,
  onKeyKnown?: (knownKey: KnownKey) => void
): Promise<PublicRequestAuthentication> => {
  const authentication = await authenticateApiKey({
    authorizationHeader: request.headers.get("authorization"),
    isEnabledForUser: deps.isEnabledForUser,
    checkLookupAllowed: () => checkLookupBudget(deps.clientIp),
    deadKeys: sharedDeadKeyCache,
    now,
  });
  if (authentication.kind === "lookup_limited") {
    return plainRefusal(
      "rate_limit_exceeded",
      buildPublicApiErrorResponse("rate_limit_exceeded", {
        retryAfterSeconds: authentication.retryAfterSeconds,
      })
    );
  }
  if (authentication.kind !== "authenticated") {
    if ("apiKeyId" in authentication) {
      onKeyKnown?.({
        apiKeyId: authentication.apiKeyId,
        userId: authentication.userId,
      });
    }
    if (countsAgainstLookupBudget(authentication.kind) && deps.clientIp) {
      await recordPublicApiUnknownKeyAttempt(deps.clientIp);
    }

    const code = ERROR_CODE_BY_REFUSAL[authentication.kind];
    if (!("shouldAnswerErrorsAsText" in authentication)) {
      return plainRefusal(code, buildPublicApiErrorResponse(code));
    }
    const text = readKnownKeyText(authentication);

    return {
      kind: "refused",
      response: buildPublicApiErrorResponse(code, {
        message: toErrorMessage(text),
      }),
      refusal: {
        code,
        shouldAnswerAsText: authentication.shouldAnswerErrorsAsText,
        text,
      },
    };
  }

  const { apiKey, userId } = authentication;
  onKeyKnown?.({ apiKeyId: apiKey.id, userId });
  const keyBudget = await checkPublicApiKeyRateLimit(apiKey.id);
  if (!keyBudget.success) {
    return plainRefusal("rate_limit_exceeded", rateLimitedResponse(keyBudget));
  }
  const accountBudget = await checkPublicApiAccountRateLimit(userId);
  if (!accountBudget.success) {
    return plainRefusal(
      "rate_limit_exceeded",
      rateLimitedResponse(accountBudget)
    );
  }

  // After the limiters, so a throttled client never reaches this query. A key
  // of an account that has not paid enough is refused, not revoked.
  if (deps.shouldCheckPayments ?? true) {
    const progress = await getApiPaymentProgress(userId);
    if (!progress.isMet) {
      const text = buildPurchaseRequiredText(progress);

      return {
        kind: "refused",
        response: buildPublicApiErrorResponse("purchase_required", {
          message: toErrorMessage(text),
        }),
        refusal: {
          code: "purchase_required",
          shouldAnswerAsText: apiKey.shouldAnswerErrorsAsText,
          text,
        },
      };
    }
  }

  scheduleKeyUse(deps.runAfterResponse, apiKey.id, now);

  return { kind: "authenticated", apiKey, userId };
};
