import type { GatewayHttpClient } from "@/server/integrations/ai-gateway/gateway-http";
import {
  type EstimateReason,
  type SettleInput,
  type SettleResult,
  settleApiRequest,
} from "@/server/modules/public-api/charge-api-usage";
import type { TokenUsage } from "@/server/modules/public-api/extract-token-usage";
import type { RequestHolds } from "@/server/modules/public-api/request-holds";
import type { RequestLog } from "@/server/modules/public-api/request-log";
import type { StreamLimits } from "@/server/modules/public-api/stream-limits";

export type RelayContext = {
  userId: string;
  apiKeyId: string;
  modelId: string;
  gateway: GatewayHttpClient;
  holds: RequestHolds;
  /** The request's reserved budget in USD: charged when no cost is found. */
  fallbackUsd: number;
  /** The catalog prices the model above zero (a cost of 0 is then logged). */
  isModelPriced: boolean;
  /** What the request held, minor units: a real cost above it is logged. */
  heldMinor: number;
  /** Limits of a streamed answer; `deadlineMs` counts from the stream's start. */
  streamLimits: StreamLimits;
  settleOptions?: Pick<SettleInput, "schedule" | "sleep" | "nowMs">;
  runAfterResponse: (task: () => Promise<void>) => void;
  requestLog: RequestLog;
};

/** A relay in progress: the context plus what the upstream's headers named. */
export type ActiveRelay = RelayContext & {
  /** The gateway's `x-generation-id` header; known before any body byte. */
  upstreamGenerationId: string | null;
};

export type SettledUsage = {
  costUsd: number | null;
  generationId: string | null;
  webSearchCalls?: number | null;
};

/** One settlement per request, however many paths ask for it. */
const settlements = new WeakMap<RequestHolds, Promise<SettleResult>>();

/**
 * Settles the request once. The generation id the answer carried wins; the
 * header's is the fallback, so a lookup is possible even when the body never
 * delivered an id (a stream cut early, a body that could not be read).
 */
export const settle = (
  context: ActiveRelay,
  usage: SettledUsage,
  estimateReason?: EstimateReason
): Promise<SettleResult> => {
  const existing = settlements.get(context.holds);
  if (existing) {
    return existing;
  }
  const settlement = settleApiRequest({
    userId: context.userId,
    apiKeyId: context.apiKeyId,
    modelId: context.modelId,
    costUsd: usage.costUsd,
    generationId: usage.generationId ?? context.upstreamGenerationId,
    fallbackUsd: context.fallbackUsd,
    estimateReason,
    isModelPriced: context.isModelPriced,
    heldMinor: context.heldMinor,
    gateway: context.gateway,
    holds: context.holds,
    ...context.settleOptions,
  });
  settlements.set(context.holds, settlement);

  return settlement;
};

/** Hands a task to the platform so the function stays alive until it ends. */
export const keepAlive = (
  context: RelayContext,
  task: Promise<unknown>
): void => {
  try {
    context.runAfterResponse(async () => {
      await task;
    });
  } catch (error) {
    // Outside a request scope `after()` throws; the task still runs.
    console.error("[public-api] could not schedule the settlement", {
      apiKeyId: context.apiKeyId,
      error: error instanceof Error ? error.name : "unknown error",
    });
  }
};

export const logSettled = (
  context: RelayContext,
  status: number,
  usage: {
    costUsd: number | null;
    webSearchCalls?: number | null;
    tokenUsage?: TokenUsage;
  },
  result: SettleResult
): void =>
  context.requestLog.finish({
    status,
    costUsd: result.isEstimateCharged ? result.usdCharged : usage.costUsd,
    chargedMinor: result.chargedMinor,
    isEstimateCharged: result.isEstimateCharged,
    webSearchCalls: usage.webSearchCalls ?? null,
    ...usage.tokenUsage,
  });
