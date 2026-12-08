import type { GatewayHttpClient } from "@/server/integrations/ai-gateway/gateway-http";
import { cancelQuietly } from "@/server/modules/public-api/cancel-quietly";
import {
  type SettleInput,
  type SettleResult,
  settleApiRequest,
} from "@/server/modules/public-api/charge-api-usage";
import { buildPublicApiErrorResponse } from "@/server/modules/public-api/errors";
import { extractUsage } from "@/server/modules/public-api/extract-cost";
import type { RequestHolds } from "@/server/modules/public-api/request-holds";
import type { RequestLog } from "@/server/modules/public-api/request-log";
import { createStreamUsageReader } from "@/server/modules/public-api/stream-usage";

/** The most a non-streamed answer may weigh. */
export const MAX_ANSWER_BODY_BYTES = 16 * 1024 * 1024;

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
  settleOptions?: Pick<SettleInput, "schedule" | "sleep" | "nowMs">;
  runAfterResponse: (task: () => Promise<void>) => void;
  requestLog: RequestLog;
};

/** One settlement per request, however many paths ask for it. */
const settlements = new WeakMap<RequestHolds, Promise<SettleResult>>();

const settle = (
  context: RelayContext,
  usage: { costUsd: number | null; generationId: string | null }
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
    generationId: usage.generationId,
    fallbackUsd: context.fallbackUsd,
    isModelPriced: context.isModelPriced,
    gateway: context.gateway,
    holds: context.holds,
    ...context.settleOptions,
  });
  settlements.set(context.holds, settlement);

  return settlement;
};

/** Hands a task to the platform so the function stays alive until it ends. */
const keepAlive = (context: RelayContext, task: Promise<unknown>): void => {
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

const logSettled = (
  context: RelayContext,
  status: number,
  usage: { costUsd: number | null },
  result: SettleResult
): void =>
  context.requestLog.finish({
    status,
    costUsd: result.isEstimateCharged ? result.usdCharged : usage.costUsd,
    chargedMinor: result.chargedMinor,
    isEstimateCharged: result.isEstimateCharged,
  });

/** Reads a body up to a cap; null when it is longer or cannot be read. */
const readBodyCapped = async (
  response: Response,
  maxBytes: number
): Promise<string | null> => {
  if (!response.body) {
    return "";
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await cancelQuietly(reader);

        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(bytes);
};

const jsonAnswerHeaders = (generationId: string | null): Headers => {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  if (generationId) {
    headers.set("x-request-id", generationId);
  }

  return headers;
};

/**
 * A finished non-streamed answer. The cost is read, the answer is sanitised,
 * and when the cost is known the charge is written BEFORE the client gets its
 * answer. When it is not (or the body is unreadable) the client is answered
 * first and the lookup runs after the response: it takes seconds.
 */
const relayJsonAnswer = async (
  upstream: Response,
  context: RelayContext
): Promise<Response> => {
  const text = await readBodyCapped(upstream, MAX_ANSWER_BODY_BYTES);

  let parsed: unknown = null;
  try {
    parsed = text === null ? null : JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (typeof parsed !== "object" || parsed === null) {
    // The gateway generated something we cannot read: charge as unknown.
    keepAlive(
      context,
      settle(context, { costUsd: null, generationId: null }).then((result) =>
        logSettled(context, 502, { costUsd: null }, result)
      )
    );

    return buildPublicApiErrorResponse("upstream_error");
  }

  const usage = extractUsage(parsed);
  const answer = new Response(JSON.stringify(usage.sanitized), {
    status: upstream.status,
    headers: jsonAnswerHeaders(usage.generationId),
  });

  if (usage.costUsd !== null) {
    const result = await settle(context, usage);
    logSettled(context, upstream.status, usage, result);

    return answer;
  }
  keepAlive(
    context,
    settle(context, usage).then((result) =>
      logSettled(context, upstream.status, usage, result)
    )
  );

  return answer;
};

/**
 * A streamed answer: the client gets a stream at once, fed by a pump that
 * reads the gateway to its END whether or not the client is still there (the
 * gateway bills the whole run either way). The pump's end triggers the
 * charge; that promise is handed to the platform now, so the function lives
 * until the charge is written.
 */
const relayStream = (upstream: Response, context: RelayContext): Response => {
  const reader = upstream.body?.getReader();
  const usageReader = createStreamUsageReader();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let isClientGone = false;

  const stream = new ReadableStream<Uint8Array>({
    start: (streamController) => {
      controller = streamController;
    },
    cancel: () => {
      isClientGone = true;
    },
  });

  const send = (chunks: Uint8Array[]): void => {
    if (isClientGone) {
      return;
    }
    try {
      for (const chunk of chunks) {
        controller?.enqueue(chunk);
      }
    } catch {
      isClientGone = true;
    }
  };

  const pump = async (): Promise<void> => {
    let hasUpstreamFailed = false;
    try {
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          send(usageReader.push(value));
        }
      }
      send(usageReader.end());
    } catch (error) {
      hasUpstreamFailed = true;
      console.error("[public-api] upstream stream broke", {
        apiKeyId: context.apiKeyId,
        modelId: context.modelId,
        error: error instanceof Error ? error.name : "unknown error",
      });
    }

    if (!isClientGone) {
      try {
        if (hasUpstreamFailed) {
          controller?.error(new Error("upstream stream failed"));
        } else {
          controller?.close();
        }
      } catch {
        // The client left between the check and the call.
      }
    }

    const usage = usageReader.capture();
    const result = await settle(context, usage);
    logSettled(context, upstream.status, usage, result);
  };

  // Never rejects: `settle` and the logging below it swallow their errors.
  const pumpDone = pump().catch((error: unknown) => {
    console.error("[public-api] stream settlement failed", {
      apiKeyId: context.apiKeyId,
      error: error instanceof Error ? error.name : "unknown error",
    });
  });
  keepAlive(context, pumpDone);

  const headers = new Headers({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  const generationId = upstream.headers.get("x-generation-id");
  if (generationId) {
    headers.set("x-request-id", generationId);
  }

  return new Response(stream, { status: upstream.status, headers });
};

/**
 * The answer to a request the gateway accepted (a 2xx). Whatever goes wrong
 * here, the gateway has generated: the request is charged as "cost unknown".
 */
export const relayUpstreamAnswer = async (
  upstream: Response,
  context: RelayContext
): Promise<Response> => {
  try {
    return (upstream.headers.get("content-type") ?? "").includes(
      "text/event-stream"
    )
      ? relayStream(upstream, context)
      : await relayJsonAnswer(upstream, context);
  } catch (error) {
    console.error("[public-api] relaying the answer failed", {
      apiKeyId: context.apiKeyId,
      modelId: context.modelId,
      error: error instanceof Error ? error.name : "unknown error",
    });
    keepAlive(
      context,
      settle(context, { costUsd: null, generationId: null }).then((result) =>
        logSettled(context, 500, { costUsd: null }, result)
      )
    );

    return buildPublicApiErrorResponse("internal_error");
  }
};
