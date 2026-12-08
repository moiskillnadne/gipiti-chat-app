import { buildPublicApiErrorResponse } from "@/server/modules/public-api/errors";

/**
 * A route handler for the HTTP methods an endpoint does not serve: 405 in
 * OpenAI's error format with `Allow` naming the method it does. Export it for
 * the other methods of a route file (`export const POST = rejectMethod("GET")`).
 * `HEAD` and `OPTIONS` stay with Next's defaults; no CORS headers.
 */
export const rejectMethod = (allowedMethod: string) => (): Response =>
  buildPublicApiErrorResponse("method_not_allowed", {
    extraHeaders: { Allow: allowedMethod },
  });
