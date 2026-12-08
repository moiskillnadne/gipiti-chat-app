import { cancelQuietly } from "@/server/modules/public-api/cancel-quietly";
import { buildPublicApiErrorResponse } from "@/server/modules/public-api/errors";
import { extractUsage } from "@/server/modules/public-api/extract-cost";
import {
  type ActiveRelay,
  keepAlive,
  logSettled,
  type RelayContext,
  settle,
} from "@/server/modules/public-api/relay-settlement";
import { relayStream } from "@/server/modules/public-api/relay-stream";
import { readWithLimits } from "@/server/modules/public-api/stream-limits";

export type { RelayContext } from "@/server/modules/public-api/relay-settlement";

/** The most a non-streamed answer may weigh. */
export const MAX_ANSWER_BODY_BYTES = 16 * 1024 * 1024;

type BodyRead =
  | { kind: "text"; text: string }
  | { kind: "unreadable" }
  | { kind: "timeout" };

/**
 * Reads a body up to a size cap and a deadline. Too long, or a failing
 * stream, is "unreadable"; the deadline cancels the body ("timeout").
 */
const readBodyCapped = async (
  response: Response,
  { maxBytes, deadlineMs }: { maxBytes: number; deadlineMs: number }
): Promise<BodyRead> => {
  if (!response.body) {
    return { kind: "text", text: "" };
  }
  const reader = response.body.getReader();
  const deadlineAtMs = Date.now() + deadlineMs;
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const read = await readWithLimits({ reader, deadlineAtMs });
      if (read.kind === "deadline") {
        await cancelQuietly(reader);

        return { kind: "timeout" };
      }
      if (read.kind === "done") {
        break;
      }
      totalBytes += read.value.byteLength;
      if (totalBytes > maxBytes) {
        await cancelQuietly(reader);

        return { kind: "unreadable" };
      }
      chunks.push(read.value);
    }
  } catch {
    return { kind: "unreadable" };
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { kind: "text", text: new TextDecoder().decode(bytes) };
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
  context: ActiveRelay
): Promise<Response> => {
  const read = await readBodyCapped(upstream, {
    maxBytes: MAX_ANSWER_BODY_BYTES,
    deadlineMs: context.streamLimits.deadlineMs,
  });
  if (read.kind === "timeout") {
    // Headers came, the body never finished: the gateway generated. The
    // header's generation id (if any) is looked up, else the budget is charged.
    console.error("[public-api] answer body timed out", {
      apiKeyId: context.apiKeyId,
      userId: context.userId,
      modelId: context.modelId,
    });
    keepAlive(
      context,
      settle(context, { costUsd: null, generationId: null }, "timeout").then(
        (result) => logSettled(context, 502, { costUsd: null }, result)
      )
    );

    return buildPublicApiErrorResponse("upstream_error");
  }

  let parsed: unknown = null;
  try {
    parsed = read.kind === "text" ? JSON.parse(read.text) : null;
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
 * The answer to a request the gateway accepted (a 2xx). Whatever goes wrong
 * here, the gateway has generated: the request is charged as "cost unknown".
 */
export const relayUpstreamAnswer = async (
  upstream: Response,
  relayContext: RelayContext
): Promise<Response> => {
  // The generation id is known from the headers, before any body byte: a
  // settlement that finds no id in the body can still look the cost up.
  const context: ActiveRelay = {
    ...relayContext,
    upstreamGenerationId: upstream.headers.get("x-generation-id"),
  };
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
