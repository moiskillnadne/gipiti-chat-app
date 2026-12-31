import { ORPCError } from "@orpc/server";

const NO_STORE = "no-store";

/** An error in the envelope of every v1 answer. */
export const errorResponse = (
  error: ORPCError<string, unknown>,
  headers: Record<string, string> = {}
): Response =>
  Response.json(error.toJSON(), {
    status: error.status,
    headers: { "cache-control": NO_STORE, ...headers },
  });

export const apiError = (
  code: string,
  status: number,
  message: string,
  data: Record<string, unknown>
): ORPCError<string, unknown> => new ORPCError(code, { status, message, data });

export const noContentResponse = (): Response =>
  new Response(null, {
    status: 204,
    headers: { "cache-control": NO_STORE },
  });

export const streamResponse = (
  stream: ReadableStream<string>,
  streamHeaders: Record<string, string>
): Response =>
  new Response(stream, {
    headers: { ...streamHeaders, "cache-control": NO_STORE },
  });

/** For the methods a route does not serve: 405 in the v1 envelope. */
export const methodNotAllowed =
  (allowedMethod: "GET" | "POST") => (): Response =>
    errorResponse(
      apiError("METHOD_NOT_SUPPORTED", 405, "This method is not supported.", {
        reason: "method_not_allowed",
      }),
      { allow: allowedMethod }
    );
