import { causeChain } from "@/server/db/unique-violation";

/**
 * What an alert or a log may say about a failure: its name and the SQLSTATE,
 * never the message (a failed query's message lists its bound values).
 */
export const describeErrorSafely = (
  error: unknown
): { errorName: string; sqlState?: string } => {
  const code = causeChain(error).find(
    (link) => typeof link.code === "string"
  )?.code;

  return {
    errorName: error instanceof Error ? error.name : "unknown",
    ...(code ? { sqlState: code } : {}),
  };
};
