/** The fields of the one structured log line a finished request writes. */
export type RequestLogFields = {
  apiKeyId: string | null;
  userId: string | null;
  modelId: string | null;
  route: string;
  isStream: boolean;
  status: number;
  costUsd: number | null;
  chargedMinor: number | null;
  durationMs: number;
  isEstimateCharged: boolean;
  /** The gateway's billable web search calls; null when it reported none. */
  webSearchCalls: number | null;
  /** Prompt tokens, of them read from the cache, of them written to it. */
  inputTokens: number | null;
  cachedInputTokens: number | null;
  cacheWriteTokens: number | null;
  /** The `error.code` of a refusal: ours, or the gateway's when passed through. */
  errorCode: string | null;
  /** The `error.param` of a refusal: the request field it is about. */
  errorParam: string | null;
  /** Who refused: this API, or the gateway (a passed-through or hidden error). */
  errorSource: ErrorSource | null;
  /** The `type` of a refused hosted tool, when it is a plain identifier. */
  refusedToolType: string | null;
  /** Passed tool types outside the known set; absent when there are none. */
  unrecognizedToolTypes?: string[];
  /**
   * A refusal that went out as a 200 model answer (the key's "errors as
   * answer" option). `errorCode` still names the refusal. Absent otherwise.
   */
  isAnsweredAsText?: true;
};

export type ErrorSource = "api" | "gateway";

/** What a refusal adds to the log line; every field is a short identifier. */
export type RequestErrorFields = Partial<
  Pick<
    RequestLogFields,
    | "errorCode"
    | "errorParam"
    | "errorSource"
    | "refusedToolType"
    | "isAnsweredAsText"
  >
>;

const SERVER_ERROR_STATUS = 500;
const CLIENT_ERROR_STATUS = 400;

/**
 * Ids, model, status, cost, timing and the identifiers of a refusal only:
 * never a key, header, body or error message. A refusal is a warning and a
 * server-side failure an error, so the Vercel log filters by level find them.
 */
export const logRequestFinished = (fields: RequestLogFields): void => {
  // A refusal answered as text has status 200 but is still a refusal.
  if (fields.isAnsweredAsText) {
    console.warn("[public-api] request", fields);
    return;
  }
  if (fields.status >= SERVER_ERROR_STATUS) {
    console.error("[public-api] request", fields);
    return;
  }
  if (fields.status >= CLIENT_ERROR_STATUS) {
    console.warn("[public-api] request", fields);
    return;
  }
  console.info("[public-api] request", fields);
};

/**
 * Remembers who and what a request is while it runs, and writes the log line
 * exactly once, whichever path finishes the request.
 */
export const createRequestLog = ({
  route,
  nowMs,
}: {
  route: string;
  nowMs: () => number;
}) => {
  const startedAtMs = nowMs();
  const state = {
    apiKeyId: null as string | null,
    userId: null as string | null,
    modelId: null as string | null,
    isStream: false,
    unrecognizedToolTypes: [] as string[],
  };
  let isWritten = false;

  const finish = (
    outcome: Pick<RequestLogFields, "status"> &
      Partial<
        Pick<
          RequestLogFields,
          | "costUsd"
          | "chargedMinor"
          | "isEstimateCharged"
          | "webSearchCalls"
          | "inputTokens"
          | "cachedInputTokens"
          | "cacheWriteTokens"
        >
      > &
      RequestErrorFields
  ): void => {
    if (isWritten) {
      return;
    }
    isWritten = true;
    const { unrecognizedToolTypes, ...rest } = state;
    logRequestFinished({
      ...rest,
      ...(unrecognizedToolTypes.length > 0 ? { unrecognizedToolTypes } : {}),
      route,
      costUsd: null,
      chargedMinor: null,
      isEstimateCharged: false,
      webSearchCalls: null,
      inputTokens: null,
      cachedInputTokens: null,
      cacheWriteTokens: null,
      errorCode: null,
      errorParam: null,
      errorSource: null,
      refusedToolType: null,
      ...outcome,
      durationMs: nowMs() - startedAtMs,
    });
  };

  return { state, finish };
};

export type RequestLog = ReturnType<typeof createRequestLog>;
