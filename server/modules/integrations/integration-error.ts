import { MCPClientError } from "@ai-sdk/mcp";

export type IntegrationFailureCode =
  /** The access was revoked or expired: only the user can fix it. */
  | "needs_reauth"
  | "not_connected"
  | "no_permission"
  | "timeout"
  /** A read the service makes only once the user has approved it there. */
  | "needs_approval"
  /** Refused with a 4xx: it was not carried out. */
  | "rejected"
  | "unavailable";

/** A failure with a code; the service's own text is never in it. */
export class IntegrationError extends Error {
  readonly code: IntegrationFailureCode;
  /** The `access ended` line tells of this failure: it needs no second one. */
  readonly isAccessEndLogged: boolean;

  constructor(
    code: IntegrationFailureCode,
    options?: ErrorOptions & { isAccessEndLogged?: boolean }
  ) {
    super(`Integration call failed: ${code}`, options);
    this.name = "IntegrationError";
    this.code = code;
    this.isAccessEndLogged = options?.isAccessEndLogged ?? false;
  }
}

/** `MissingRequiredClientCapability`: the call needs a question answered. */
const MISSING_CAPABILITY_RPC_CODE = -32_021;
const HTTP_BAD_REQUEST = 400;
const HTTP_SERVER_ERROR = 500;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const MAX_CAUSE_DEPTH = 5;

const findInCauses = <T>(
  error: unknown,
  pick: (link: unknown) => T | undefined
): T | undefined => {
  let current = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    const found = pick(current);
    if (found !== undefined) {
      return found;
    }
    if (!(current instanceof Error)) {
      return;
    }
    current = current.cause;
  }
};

const statusOf = (error: unknown): number | undefined =>
  findInCauses(error, (link) =>
    MCPClientError.isInstance(link) ? link.statusCode : undefined
  );

const rpcCodeOf = (error: unknown): number | undefined =>
  findInCauses(error, (link) =>
    MCPClientError.isInstance(link) ? link.code : undefined
  );

/** The numbers of a failure, safe to log: no message and no body. */
export const failureNumbersOf = (
  error: unknown
): { rpcCode?: number; statusCode?: number } => ({
  rpcCode: rpcCodeOf(error),
  statusCode: statusOf(error),
});

export const isUnauthorized = (error: unknown): boolean =>
  statusOf(error) === HTTP_UNAUTHORIZED;

export const toIntegrationError = (error: unknown): IntegrationError => {
  if (error instanceof IntegrationError) {
    return error;
  }
  const status = statusOf(error);
  if (rpcCodeOf(error) === MISSING_CAPABILITY_RPC_CODE) {
    return new IntegrationError("needs_approval", { cause: error });
  }
  if (status === HTTP_UNAUTHORIZED) {
    return new IntegrationError("needs_reauth", { cause: error });
  }
  if (status === HTTP_FORBIDDEN) {
    return new IntegrationError("no_permission", { cause: error });
  }
  if (
    status !== undefined &&
    status >= HTTP_BAD_REQUEST &&
    status < HTTP_SERVER_ERROR
  ) {
    return new IntegrationError("rejected", { cause: error });
  }
  const isTimeout = findInCauses(error, (link) =>
    link instanceof Error && link.name === "TimeoutError" ? true : undefined
  );

  return new IntegrationError(isTimeout ? "timeout" : "unavailable", {
    cause: error,
  });
};
