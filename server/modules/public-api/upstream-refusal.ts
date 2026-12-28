import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { cancelQuietly } from "@/server/modules/public-api/cancel-quietly";
import {
  buildPublicApiErrorResponse,
  type PublicApiErrorCode,
} from "@/server/modules/public-api/errors";
import { extractUsage } from "@/server/modules/public-api/extract-cost";

/**
 * Statuses that are about the client's request and already come in the
 * OpenAI error shape: passed through. Every other status is about our gateway
 * account or the gateway itself and never reaches the client.
 */
const PASS_THROUGH_STATUSES: ReadonlySet<number> = new Set([
  400, 404, 413, 422,
]);
/** The gateway refused our account itself: every user is affected. */
const ACCOUNT_STATUSES: ReadonlySet<number> = new Set([401, 402, 403]);
const MAX_ERROR_BODY_BYTES = 256 * 1024;
const UPSTREAM_BUSY_RETRY_SECONDS = 5;

export const isPassThroughStatus = (status: number): boolean =>
  PASS_THROUGH_STATUSES.has(status);

const readLimitedText = async (response: Response): Promise<string | null> => {
  const text = await response.text();

  return text.length > MAX_ERROR_BODY_BYTES ? null : text;
};

const FALLBACK_CODE_BY_STATUS: Record<number, PublicApiErrorCode> = {
  404: "model_not_found",
  413: "request_too_large",
};

/**
 * The client's own mistake, as the gateway reported it: its JSON error body
 * (sanitised like any answer) with its status. A body that is not a JSON
 * object is replaced by the API's generic error, so nothing unknown is relayed.
 */
export const relayClientError = async (
  upstream: Response
): Promise<Response> => {
  let parsed: unknown = null;
  try {
    const text = await readLimitedText(upstream);
    parsed = text === null ? null : JSON.parse(text);
  } catch {
    parsed = null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return buildPublicApiErrorResponse(
      FALLBACK_CODE_BY_STATUS[upstream.status] ?? "invalid_request"
    );
  }

  return new Response(JSON.stringify(extractUsage(parsed).sanitized), {
    status: upstream.status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
};

/**
 * What the client is told when the gateway refuses for a reason of ours:
 * 429 is "busy" (503 with a retry), everything else is a 502. The upstream
 * body is dropped unread, and only the status is logged.
 */
export const refuseForUpstream = async ({
  upstream,
  apiKeyId,
  modelId,
}: {
  upstream: Response;
  apiKeyId: string;
  modelId: string;
}): Promise<Response> => {
  await cancelQuietly(upstream.body);
  console.error("[public-api] upstream refused", {
    status: upstream.status,
    apiKeyId,
    modelId,
  });
  if (ACCOUNT_STATUSES.has(upstream.status)) {
    scheduleOpsAlert({
      key: "gateway-account-refused",
      dedupeId: String(upstream.status),
      title: `AI Gateway отклонил наш запрос (${upstream.status})`,
      message:
        "Обычно это кончившиеся деньги на счёте Vercel AI Gateway или неверный ключ: тогда не отвечает ни одна модель. Проверьте баланс и ключ в Vercel.",
      details: { status: upstream.status, apiKeyId, modelId },
    });
  }

  return upstream.status === 429
    ? buildPublicApiErrorResponse("service_unavailable", {
        extraHeaders: { "Retry-After": String(UPSTREAM_BUSY_RETRY_SECONDS) },
      })
    : buildPublicApiErrorResponse("upstream_error");
};
