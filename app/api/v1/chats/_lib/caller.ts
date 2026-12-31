import type { InitialContext } from "@/server/api/_kit/context";
import { identifyCaller } from "@/server/api/_kit/middleware";
import { apiError } from "./responses";

const REQUEST_ID_PATTERN = /^[\w-]{8,64}$/;

/** The id of a request in logs: the client's own when it is well formed. */
export const requestIdOf = (request: Request): string => {
  const proposed = request.headers.get("x-request-id");

  return proposed && REQUEST_ID_PATTERN.test(proposed)
    ? proposed
    : crypto.randomUUID();
};

/**
 * The signed-in user of a raw v1 route, checked as `requireAuth` checks it
 * (bearer or cookie, and the same-origin proof of a cookie caller). Throws the
 * v1 error for anyone else.
 */
export const requireUserId = async (
  request: Request,
  requestId: string
): Promise<string> => {
  const context: InitialContext = { request, transport: "http", requestId };
  const principal = await identifyCaller(context);
  if (!principal) {
    throw apiError("UNAUTHORIZED", 401, "Authentication is required.", {
      reason: "not_authenticated",
    });
  }
  return principal.userId;
};
