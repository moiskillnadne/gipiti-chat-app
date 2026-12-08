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
};

/** Ids, model, status, cost and timing only: never a key, header or body. */
export const logRequestFinished = (fields: RequestLogFields): void => {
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
  };
  let isWritten = false;

  const finish = (
    outcome: Pick<RequestLogFields, "status"> &
      Partial<
        Pick<RequestLogFields, "costUsd" | "chargedMinor" | "isEstimateCharged">
      >
  ): void => {
    if (isWritten) {
      return;
    }
    isWritten = true;
    logRequestFinished({
      ...state,
      route,
      costUsd: null,
      chargedMinor: null,
      isEstimateCharged: false,
      ...outcome,
      durationMs: nowMs() - startedAtMs,
    });
  };

  return { state, finish };
};

export type RequestLog = ReturnType<typeof createRequestLog>;
