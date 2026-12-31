import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";

/**
 * What a log may say about a failed lookup. Never the message or the error
 * itself: a gateway error carries the request, with the query or the address.
 */
export const describeLookupError = (
  error: unknown
): {
  errorName: string;
  code?: string;
  toolError?: string;
  statusCode?: number;
} => {
  const { code, toolError, statusCode } = (error ?? {}) as {
    code?: unknown;
    toolError?: unknown;
    statusCode?: unknown;
  };

  return {
    errorName: describeErrorSafely(error).errorName,
    ...(typeof code === "string" ? { code } : {}),
    ...(typeof toolError === "string" ? { toolError } : {}),
    ...(typeof statusCode === "number" ? { statusCode } : {}),
  };
};
