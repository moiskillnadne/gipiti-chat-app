import {
  checkPublicApiAccountRateLimit,
  checkPublicApiBadKeyIpLimit,
  checkPublicApiKeyRateLimit,
  getRateLimitResetSeconds,
  type RateLimitResult,
  recordPublicApiBadKeyAttempt,
} from "@/server/http/rate-limit";
import { getGatewayCatalog } from "@/server/integrations/ai-gateway/catalog";
import type { GatewayCatalog } from "@/server/integrations/ai-gateway/parse-catalog";
import {
  type ApiKeyRefusal,
  authenticateApiKey,
  isBadKeyRefusal,
  type LookupPermission,
} from "@/server/modules/public-api/authenticate-key";
import {
  buildPublicApiErrorResponse,
  type PublicApiErrorCode,
} from "@/server/modules/public-api/errors";
import { recordApiKeyUse } from "@/server/modules/public-api/record-key-use";
import { listPublicModels } from "@/server/modules/public-api/resolve-model";

/** What `created` says for every model: the API has no per-model date. */
const MODEL_CREATED_UNIX_SECONDS = 1_767_225_600;

const FALLBACK_OWNER = "gipiti";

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
  const budget = await checkPublicApiBadKeyIpLimit(clientIp);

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

const modelListResponse = (catalog: GatewayCatalog): Response =>
  new Response(
    JSON.stringify({
      object: "list",
      data: listPublicModels(catalog).map((model) => ({
        id: model.id,
        object: "model",
        created: MODEL_CREATED_UNIX_SECONDS,
        owned_by: model.provider ?? FALLBACK_OWNER,
      })),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    }
  );

/**
 * `GET /v1/models` of the public API: a plain `Request` in, a `Response` out.
 * The order is the cheap checks first: the key's shape, the address's budget
 * of key lookups (only for a well-formed key, right before the lookup by
 * hash), the key itself, the per-key and per-account limits, then the
 * catalog. Every failure is in OpenAI's error format. The key and the
 * `Authorization` header never reach a log or a message.
 */
export const handleModelsRequest = async (
  request: Request,
  deps: PublicApiRequestDeps
): Promise<Response> => {
  const now = deps.now ?? (() => new Date());
  const getCatalog = deps.getCatalog ?? getGatewayCatalog;
  let apiKeyId: string | null = null;

  try {
    const authentication = await authenticateApiKey({
      authorizationHeader: request.headers.get("authorization"),
      isEnabledForUser: deps.isEnabledForUser,
      checkLookupAllowed: () => checkLookupBudget(deps.clientIp),
      now: now(),
    });
    if (authentication.kind === "lookup_limited") {
      return buildPublicApiErrorResponse("rate_limit_exceeded", {
        retryAfterSeconds: authentication.retryAfterSeconds,
      });
    }
    if (authentication.kind !== "authenticated") {
      if (isBadKeyRefusal(authentication.kind) && deps.clientIp) {
        await recordPublicApiBadKeyAttempt(deps.clientIp);
      }

      return buildPublicApiErrorResponse(
        ERROR_CODE_BY_REFUSAL[authentication.kind]
      );
    }

    apiKeyId = authentication.apiKey.id;
    const keyBudget = await checkPublicApiKeyRateLimit(apiKeyId);
    if (!keyBudget.success) {
      return rateLimitedResponse(keyBudget);
    }
    const accountBudget = await checkPublicApiAccountRateLimit(
      authentication.userId
    );
    if (!accountBudget.success) {
      return rateLimitedResponse(accountBudget);
    }

    scheduleKeyUse(deps.runAfterResponse, apiKeyId, now());

    const catalog = await getCatalog();
    if (!catalog) {
      return buildPublicApiErrorResponse("service_unavailable");
    }

    return modelListResponse(catalog);
  } catch (error) {
    console.error("[public-api] GET /models failed", {
      apiKeyId,
      error:
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : "unknown error",
    });

    return buildPublicApiErrorResponse("internal_error");
  }
};
