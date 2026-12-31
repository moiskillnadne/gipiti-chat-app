import { clientTooOldError } from "@/server/api/_kit/client-version";
import type { InitialContext } from "@/server/api/_kit/context";
import { identifyCaller } from "@/server/api/_kit/middleware";
import { apiError } from "./responses";

/**
 * The signed-in user of a raw v1 route, checked as `requireAuth` checks it
 * (bearer or cookie, and the same-origin proof of a cookie caller). Throws the
 * v1 error for anyone else, and first the 426 for an outdated app.
 */
export const requireUserId = async (
  request: Request,
  requestId: string
): Promise<string> => {
  const outdated = clientTooOldError(request.headers);
  if (outdated) {
    throw outdated;
  }

  const context: InitialContext = { request, transport: "http", requestId };
  const principal = await identifyCaller(context);
  if (!principal) {
    throw apiError("UNAUTHORIZED", 401, "Authentication is required.", {
      reason: "not_authenticated",
    });
  }
  return principal.userId;
};
