import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";

/**
 * What a log may say about a failed lookup. Never the message or the error
 * itself: a gateway error carries the request, with the query or the address.
 */
export const describeLookupError = (
  error: unknown
): { errorName: string; code?: string; statusCode?: number } => {
  const { code, statusCode } = (error ?? {}) as {
    code?: unknown;
    statusCode?: unknown;
  };

  return {
    errorName: describeErrorSafely(error).errorName,
    ...(typeof code === "string" ? { code } : {}),
    ...(typeof statusCode === "number" ? { statusCode } : {}),
  };
};
