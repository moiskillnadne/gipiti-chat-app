/** Errors no further call can get past: a bad key (401), no credit (402). */
export class FatalGatewayError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, cause: unknown) {
    super(
      statusCode === 401
        ? "The AI Gateway rejected the key (401). Check AI_GATEWAY_API_KEY in .env.local."
        : "The AI Gateway has no credit left for this key (402). Top it up or raise its budget.",
      { cause }
    );
    this.name = "FatalGatewayError";
    this.statusCode = statusCode;
  }
}

const FATAL_STATUSES = new Set([401, 402]);
const MAX_CAUSE_DEPTH = 5;

type ErrorLike = {
  statusCode?: unknown;
  cause?: unknown;
  lastError?: unknown;
};

/** The 401 or 402 behind an error, also when the SDK wrapped it. */
export const findFatalStatus = (error: unknown, depth = 0): number | null => {
  if (typeof error !== "object" || error === null || depth > MAX_CAUSE_DEPTH) {
    return null;
  }
  const { statusCode, cause, lastError } = error as ErrorLike;
  if (typeof statusCode === "number" && FATAL_STATUSES.has(statusCode)) {
    return statusCode;
  }
  return (
    findFatalStatus(lastError, depth + 1) ?? findFatalStatus(cause, depth + 1)
  );
};
