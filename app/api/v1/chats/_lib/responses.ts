import { ORPCError } from "@orpc/server";
import { requestIdOf } from "./request-id";

/** Every answer of these routes: never cached, named for the logs. */
const answerHeaders = (requestId: string): Record<string, string> => ({
  "cache-control": "no-store",
  "x-request-id": requestId,
});

/** An error in the envelope of every v1 answer. */
export const errorResponse = (
  error: ORPCError<string, unknown>,
  requestId: string,
  headers: Record<string, string> = {}
): Response =>
  Response.json(error.toJSON(), {
    status: error.status,
    headers: { ...headers, ...answerHeaders(requestId) },
  });

export const apiError = (
  code: string,
  status: number,
  message: string,
  data: Record<string, unknown>
): ORPCError<string, unknown> => new ORPCError(code, { status, message, data });

export const noContentResponse = (requestId: string): Response =>
  new Response(null, { status: 204, headers: answerHeaders(requestId) });

export const streamResponse = (
  stream: ReadableStream<string>,
  streamHeaders: Record<string, string>,
  requestId: string
): Response =>
  new Response(stream, {
    headers: { ...streamHeaders, ...answerHeaders(requestId) },
  });

/** For the methods a route does not serve: 405 in the v1 envelope. */
export const methodNotAllowed =
  (allowedMethod: "GET" | "POST") =>
  (request: Request): Response =>
    errorResponse(
      apiError("METHOD_NOT_SUPPORTED", 405, "This method is not supported.", {
        reason: "method_not_allowed",
      }),
      requestIdOf(request),
      { allow: allowedMethod }
    );
