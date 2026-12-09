import { getGatewayCatalog } from "@/server/integrations/ai-gateway/catalog";
import { GatewayCredentialError } from "@/server/integrations/ai-gateway/gateway-credential";
import {
  type GatewayForwardPath,
  type GatewayHttpClient,
  GatewayNetworkError,
  getGatewayHttpClient,
} from "@/server/integrations/ai-gateway/gateway-http";
import {
  type ReserveApiBudgetInput,
  type ReserveApiBudgetResult,
  reserveApiBudget,
} from "@/server/modules/billing/api-budget";
import {
  acquireTurnSlot,
  type TurnSlot,
} from "@/server/modules/billing/turn-slots";
import {
  authenticatePublicRequest,
  type PublicApiRequestDeps,
} from "@/server/modules/public-api/authenticate-request";
import {
  buildMoneyRefusalText,
  type MoneyRefusalFigures,
} from "@/server/modules/public-api/build-money-refusal-text";
import {
  type SettleInput,
  settleApiRequest,
} from "@/server/modules/public-api/charge-api-usage";
import {
  buildPublicApiErrorResponse,
  type PublicApiErrorCode,
} from "@/server/modules/public-api/errors";
import {
  affordableOutputTokens,
  affordableSearchCalls,
  detectShape,
  estimateRequestCost,
  MIN_OUTPUT_TOKENS,
  type RequestShape,
  resolveOutputCap,
} from "@/server/modules/public-api/estimate-cost";
import { RESPONSES_ROUTE } from "@/server/modules/public-api/generation-routes";
import type { ModelPricing } from "@/server/modules/public-api/model-pricing";
import {
  isBackgroundRequest,
  prepareUpstreamBody,
} from "@/server/modules/public-api/prepare-upstream-body";
import { readErrorFields } from "@/server/modules/public-api/read-error-fields";
import { readRequestBody } from "@/server/modules/public-api/read-request-body";
import {
  buildRefusalAnswer,
  isAnswerableRefusal,
} from "@/server/modules/public-api/refusal-as-answer";
import {
  type BilingualText,
  toAnswerText,
  toErrorMessage,
} from "@/server/modules/public-api/refusal-texts";
import { relayUpstreamAnswer } from "@/server/modules/public-api/relay-answer";
import { createRequestHolds } from "@/server/modules/public-api/request-holds";
import {
  createRequestLog,
  type RequestErrorFields,
} from "@/server/modules/public-api/request-log";
import {
  isKnownButNotOffered,
  resolvePublicModel,
} from "@/server/modules/public-api/resolve-model";
import {
  DEFAULT_STREAM_LIMITS,
  type StreamLimits,
} from "@/server/modules/public-api/stream-limits";
import {
  isPassThroughStatus,
  refuseForUpstream,
  relayClientError,
} from "@/server/modules/public-api/upstream-refusal";
import {
  listUnrecognizedToolTypes,
  type WebSearchRule,
} from "@/server/modules/public-api/validate-request-body";

/** How long a hold or a slot lives if it is never released (a crashed run). */
const HOLD_TTL_MS = 15 * 60 * 1000;
const CONCURRENCY_RETRY_SECONDS = 5;
const CONTENDED_RETRY_SECONDS = 1;
const WEB_SEARCH_GATEWAY_PREFIX = "openai/";

export type GenerationRoute = {
  /** The route as clients know it, for the log. */
  name: string;
  upstreamPath: GatewayForwardPath;
  allowedShapes: readonly RequestShape[];
};

export type GenerationDeps = PublicApiRequestDeps & {
  /** Test seams. */
  gateway?: GatewayHttpClient;
  reserveBudget?: (
    input: ReserveApiBudgetInput
  ) => Promise<ReserveApiBudgetResult>;
  acquireSlot?: (input: {
    userId: string;
    kind: "api";
    ttlMs: number;
  }) => Promise<TurnSlot | null>;
  settleOptions?: Pick<SettleInput, "schedule" | "sleep" | "nowMs">;
  /** Test seam: the deadline of the answer, counted from the forward. */
  streamLimits?: StreamLimits;
  nowMs?: () => number;
};

/** What a refusal answered as text needs to know about the request. */
type AnswerRequestInfo = {
  shape: RequestShape;
  isStream: boolean;
  model: string;
};

/** A refusal that comes from the gateway, not from this API's own checks. */
const FROM_GATEWAY: RequestErrorFields = { errorSource: "gateway" };

const refuse = (
  code: PublicApiErrorCode,
  options?: Parameters<typeof buildPublicApiErrorResponse>[1]
): Response => buildPublicApiErrorResponse(code, options);

/**
 * `POST` of the three paid routes: a plain `Request` in, a `Response` out.
 * In order: authenticate, read the body, find the model, take an `api` slot,
 * estimate and reserve the budget, forward, then relay the answer and charge
 * what the gateway reports. Every path that ends the request without a
 * charge releases the budget hold and the slot; the paths that charge hand
 * both to `settleApiRequest`, which releases them after the charge. Nothing
 * of a key, a header, a request or a response body reaches a log.
 */
export const handleGenerationRequest = async (
  request: Request,
  deps: GenerationDeps,
  route: GenerationRoute
): Promise<Response> => {
  const now = deps.now ?? (() => new Date());
  const nowMs = deps.nowMs ?? Date.now;
  const gateway = deps.gateway ?? getGatewayHttpClient();
  const getCatalog = deps.getCatalog ?? getGatewayCatalog;
  const reserve = deps.reserveBudget ?? reserveApiBudget;
  const acquireSlot = deps.acquireSlot ?? acquireTurnSlot;
  const requestLog = createRequestLog({ route: route.name, nowMs });
  const { state } = requestLog;

  let slot: TurnSlot | null = null;
  let reservation:
    | Extract<ReserveApiBudgetResult, { kind: "reserved" }>["reservation"]
    | null = null;
  let isRelaying = false;
  let answerInfo: AnswerRequestInfo | null = null;

  const releaseHeld = async (): Promise<void> => {
    if (reservation) {
      await createRequestHolds({
        budget: reservation,
        slot: slot ?? { release: () => Promise.resolve() },
      }).release();
    } else {
      await slot?.release();
    }
  };

  /**
   * Ends a request that charges nothing: release, log, answer. A refusal
   * logs its code and field (read from the answer) and who refused.
   */
  const end = async (
    response: Response,
    isHeld = true,
    details: RequestErrorFields = {}
  ): Promise<Response> => {
    if (isHeld) {
      await releaseHeld();
    }
    const errorFields = response.ok
      ? {}
      : {
          ...(await readErrorFields(response)),
          errorSource: "api" as const,
        };
    requestLog.finish({ status: response.status, ...errorFields, ...details });

    return response;
  };

  /**
   * The request's shape, mode and model for an answer in place of an error:
   * known once the body has been read; a refusal of the authentication comes
   * before that, so the body is read now. Null when it cannot be read.
   */
  const readAnswerInfo = async (): Promise<AnswerRequestInfo | null> => {
    if (answerInfo) {
      return answerInfo;
    }
    const read = await readRequestBody(request);
    if (read.kind === "refused") {
      return null;
    }
    answerInfo = {
      shape: detectShape(read.body, route.allowedShapes),
      isStream: read.body.stream === true,
      model: read.model,
    };

    return answerInfo;
  };

  /**
   * Ends a refusal with its text: a standard error, or, when the key asked for
   * it and the code is one a key may ask for, a 200 model answer carrying the
   * same text. Nothing is charged either way and the holds are released as in
   * `end`. A body that cannot be read leaves the standard error.
   */
  const refuseWithText = async ({
    code,
    text,
    shouldAnswerAsText,
    isHeld,
  }: {
    code: PublicApiErrorCode;
    text: BilingualText | null;
    shouldAnswerAsText: boolean;
    isHeld: boolean;
  }): Promise<Response> => {
    const errorResponse = refuse(
      code,
      text ? { message: toErrorMessage(text) } : undefined
    );
    if (!(text && shouldAnswerAsText && isAnswerableRefusal(code))) {
      return await end(errorResponse, isHeld);
    }
    const info = await readAnswerInfo();
    if (!info) {
      return await end(errorResponse, isHeld);
    }
    state.isStream = info.isStream;
    if (isHeld) {
      await releaseHeld();
    }
    requestLog.finish({
      status: 200,
      errorCode: code,
      errorSource: "api",
      isAnsweredAsText: true,
    });

    return buildRefusalAnswer({
      ...info,
      text: toAnswerText(text),
      code,
      now: now(),
    });
  };

  /**
   * The forward failed. Before the request can have reached the gateway: no
   * charge. After the 700 s headers timeout: the gateway may be generating,
   * so the reserved budget is charged as "cost unknown" (no generation id is
   * known, so there is no lookup). Any other failure after the send: no
   * charge (nothing is known to have been generated), logged loudly.
   */
  const answerNetworkFailure = async ({
    error,
    modelId,
    fallbackUsd,
    isModelPriced,
  }: {
    error: GatewayNetworkError;
    modelId: string;
    fallbackUsd: number;
    isModelPriced: boolean;
  }): Promise<Response> => {
    if (!error.isRequestSent) {
      console.error("[public-api] gateway unreachable", {
        apiKeyId: state.apiKeyId,
        modelId,
        reason: error.reason,
      });

      return await end(refuse("upstream_error"), true, FROM_GATEWAY);
    }
    const { apiKeyId, userId } = state;
    if (
      error.reason !== "timeout" ||
      !reservation ||
      !slot ||
      !userId ||
      !apiKeyId
    ) {
      console.error("[public-api] upstream failed after send, not charged", {
        apiKeyId: state.apiKeyId,
        userId: state.userId,
        modelId,
        reason: error.reason,
      });

      return await end(refuse("upstream_error"), true, FROM_GATEWAY);
    }

    // The settlement releases the holds, so the catch below must not.
    isRelaying = true;
    const result = await settleApiRequest({
      userId,
      apiKeyId,
      modelId,
      costUsd: null,
      generationId: null,
      fallbackUsd,
      estimateReason: "timeout",
      isModelPriced,
      heldMinor: reservation.heldMinor,
      gateway,
      holds: createRequestHolds({ budget: reservation, slot }),
      ...deps.settleOptions,
    });
    requestLog.finish({
      status: 502,
      costUsd: result.usdCharged,
      chargedMinor: result.chargedMinor,
      isEstimateCharged: result.isEstimateCharged,
      errorCode: "upstream_error",
      ...FROM_GATEWAY,
    });

    return refuse("upstream_error");
  };

  try {
    const authentication = await authenticatePublicRequest(
      request,
      deps,
      now(),
      (knownKey) => {
        state.apiKeyId = knownKey.apiKeyId;
        state.userId = knownKey.userId;
      }
    );
    if (authentication.kind === "refused") {
      const { refusal } = authentication;
      if (!(refusal.text && refusal.shouldAnswerAsText)) {
        return await end(authentication.response, false);
      }

      return await refuseWithText({ ...refusal, isHeld: false });
    }
    const { apiKey, userId } = authentication;
    state.userId = userId;

    // A refusal of money, with the numbers of this account and this key.
    const refuseForMoney = async (
      figures: MoneyRefusalFigures
    ): Promise<Response> =>
      await refuseWithText({
        code: figures.code,
        text: await buildMoneyRefusalText({ figures, userId }),
        shouldAnswerAsText: apiKey.shouldAnswerErrorsAsText,
        isHeld: true,
      });

    const read = await readRequestBody(request);
    if (read.kind === "refused") {
      return await end(refuse(read.code, { message: read.message }), false);
    }
    const { body } = read;
    state.isStream = body.stream === true;
    answerInfo = {
      shape: detectShape(body, route.allowedShapes),
      isStream: state.isStream,
      model: read.model,
    };

    const catalog = await getCatalog();
    if (!catalog) {
      return await end(refuse("service_unavailable"), false);
    }
    const model = resolvePublicModel(read.model, catalog);
    if (!model) {
      return await end(
        refuse(
          isKnownButNotOffered(read.model)
            ? "model_not_supported"
            : "model_not_found"
        ),
        false
      );
    }
    state.modelId = model.id;

    const shape = detectShape(body, route.allowedShapes);
    if (isBackgroundRequest(body)) {
      return await end(
        refuse("invalid_request", {
          param: "background",
          message:
            "Фоновые запросы (`background`) не поддерживаются. / Background requests (`background`) are not supported.",
        }),
        false
      );
    }
    // Only OpenAI models honour `max_tool_calls` and report the full cost.
    const webSearch = decideWebSearchRule(route, model);
    const estimated = estimateRequestCost({
      body,
      shape,
      pricing: model.pricing,
      gatewayModelId: model.gatewayId,
      webSearch,
    });
    if (estimated.kind === "invalid") {
      return await end(
        refuse("invalid_request", {
          message: estimated.message,
          param: estimated.param,
        }),
        false,
        { refusedToolType: estimated.toolType ?? null }
      );
    }
    const { estimate } = estimated;
    state.unrecognizedToolTypes = listUnrecognizedToolTypes(body);

    slot = await acquireSlot({ userId, kind: "api", ttlMs: HOLD_TTL_MS });
    if (!slot) {
      return await end(
        refuse("concurrency_limit_exceeded", {
          retryAfterSeconds: CONCURRENCY_RETRY_SECONDS,
        }),
        false
      );
    }

    const reserved = await reserve({
      userId,
      apiKeyId: apiKey.id,
      keySpendLimitMinor: apiKey.spendLimitMinor,
      wantedUsd: estimate.wantedUsd,
      minimumUsd: estimate.minimumUsd,
      ttlMs: HOLD_TTL_MS,
      now: now(),
    });
    // The numbers come from the reservation that refused, not a second read.
    if (reserved.kind === "no_balance") {
      return await refuseForMoney({
        code: "insufficient_balance",
        currencyCode: null,
        availableMinor: null,
        requiredMinor: null,
      });
    }
    if (reserved.kind === "insufficient_balance") {
      return await refuseForMoney({
        code: "insufficient_balance",
        currencyCode: reserved.currencyCode,
        availableMinor: reserved.availableMinor,
        requiredMinor: reserved.requiredMinor,
      });
    }
    if (reserved.kind === "key_limit_reached") {
      return await refuseForMoney({
        code: "key_spend_limit_reached",
        currencyCode: reserved.currencyCode,
        limitMinor: reserved.limitMinor,
        spentMinor: reserved.spentMinor,
        requiredMinor: null,
      });
    }
    if (reserved.kind !== "reserved") {
      return await end(refuseForReservation(reserved));
    }
    reservation = reserved.reservation;

    const searchCalls = affordableSearchCalls({
      budgetUsd: reservation.budgetUsd,
      estimate,
      pricing: model.pricing,
    });
    const affordableTokens = affordableOutputTokens({
      budgetUsd: reservation.budgetUsd,
      estimate,
      pricing: model.pricing,
      searchCalls,
    });
    if (affordableTokens < MIN_OUTPUT_TOKENS) {
      // What the hold pays for is all the code knows of the shortfall: the
      // minimum output's price is in USD only.
      return await refuseForMoney({
        code: "insufficient_balance",
        currencyCode: reservation.currencyCode,
        availableMinor: reservation.heldMinor,
        requiredMinor: null,
      });
    }

    const upstreamBody = prepareUpstreamBody({
      body,
      gatewayModelId: model.gatewayId,
      shape,
      outputCap: resolveOutputCap({ estimate, affordableTokens }),
      searchCalls,
    });

    const forwardedAtMs = nowMs();
    let upstream: Response;
    try {
      upstream = await gateway.forward({
        path: route.upstreamPath,
        body: upstreamBody,
      });
    } catch (error) {
      if (error instanceof GatewayCredentialError) {
        console.error("[public-api] no gateway credential", {
          apiKeyId: apiKey.id,
        });

        return await end(refuse("service_unavailable"));
      }
      if (error instanceof GatewayNetworkError) {
        return await answerNetworkFailure({
          error,
          modelId: model.id,
          fallbackUsd: reservation.budgetUsd,
          isModelPriced: isPriced(model.pricing),
        });
      }
      throw error;
    }
    if (!upstream.ok) {
      if (isPassThroughStatus(upstream.status)) {
        return await end(await relayClientError(upstream), true, FROM_GATEWAY);
      }

      return await end(
        await refuseForUpstream({
          upstream,
          apiKeyId: apiKey.id,
          modelId: model.id,
        }),
        true,
        FROM_GATEWAY
      );
    }

    // From here the relay owns the holds: it releases them after the charge.
    isRelaying = true;
    return await relayUpstreamAnswer(upstream, {
      userId,
      apiKeyId: apiKey.id,
      modelId: model.id,
      gateway,
      holds: createRequestHolds({
        budget: reservation,
        slot,
      }),
      fallbackUsd: reservation.budgetUsd,
      streamLimits: remainingStreamLimits(
        deps.streamLimits ?? DEFAULT_STREAM_LIMITS,
        nowMs() - forwardedAtMs
      ),
      isModelPriced: isPriced(model.pricing),
      heldMinor: reservation.heldMinor,
      settleOptions: deps.settleOptions,
      runAfterResponse: deps.runAfterResponse,
      requestLog,
    });
  } catch (error) {
    console.error("[public-api] generation request failed", {
      apiKeyId: state.apiKeyId,
      userId: state.userId,
      modelId: state.modelId,
      isRelaying,
      error:
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : "unknown error",
    });

    // Once the relay has the holds it settles and releases them itself.
    if (!isRelaying) {
      await releaseHeld();
    }
    requestLog.finish({
      status: 500,
      errorCode: "internal_error",
      errorSource: "api",
    });

    return refuse("internal_error");
  }
};

const decideWebSearchRule = (
  route: GenerationRoute,
  model: { gatewayId: string; pricing: ModelPricing }
): WebSearchRule => {
  if (route.name !== RESPONSES_ROUTE.name) {
    return "wrong_route";
  }
  if (!model.gatewayId.startsWith(WEB_SEARCH_GATEWAY_PREFIX)) {
    return "wrong_model";
  }

  return model.pricing.webSearchUsdPerCall === null ? "unpriced" : "allowed";
};

const isPriced = (pricing: ModelPricing): boolean =>
  pricing.maxInputUsdPerToken > 0 || pricing.maxOutputUsdPerToken > 0;

/** The answer's limits once the forward has already used `elapsedMs`. */
const remainingStreamLimits = (
  limits: StreamLimits,
  elapsedMs: number
): StreamLimits => ({
  deadlineMs: Math.max(0, limits.deadlineMs - elapsedMs),
});

/** The refusals of the hold that are not about money (those carry numbers). */
const refuseForReservation = (
  result: Exclude<
    ReserveApiBudgetResult,
    {
      kind:
        | "reserved"
        | "no_balance"
        | "insufficient_balance"
        | "key_limit_reached";
    }
  >
): Response => {
  switch (result.kind) {
    case "contended":
      return refuse("rate_limit_exceeded", {
        retryAfterSeconds: CONTENDED_RETRY_SECONDS,
      });
    case "pricing_unavailable":
    case "unavailable":
      return refuse("service_unavailable");
    default:
      return refuse("internal_error");
  }
};
