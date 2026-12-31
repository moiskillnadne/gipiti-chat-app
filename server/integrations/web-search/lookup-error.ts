/** The fixed kinds of the gateway's `GatewayToolError`, which it does not export. */
const TOOL_ERROR_KINDS = [
  "api_error",
  "configuration_error",
  "execution_error",
  "gateway_rate_limit",
  "invalid_input",
  "rate_limit",
  "timeout",
  "unknown",
  "unknown_tool",
] as const;

export type ToolErrorKind = (typeof TOOL_ERROR_KINDS)[number];

export type LookupErrorCode =
  | "tool_error"
  | "no_tool_result"
  | "unusable_answer";

export type LookupErrorDetails = {
  toolError?: ToolErrorKind;
  statusCode?: number;
};

/** A lookup that gave no results. Its fields are safe to log; `cause` is not. */
export class LookupError extends Error {
  code: LookupErrorCode;
  toolError?: ToolErrorKind;
  statusCode?: number;

  constructor(
    code: LookupErrorCode,
    { toolError, statusCode, cause }: LookupErrorDetails & ErrorOptions = {}
  ) {
    super(`Web lookup failed: ${code}`, { cause });
    this.name = "LookupError";
    this.code = code;
    this.toolError = toolError;
    this.statusCode = statusCode;
  }
}

/** What may be kept of a gateway tool error: never its message. */
export const readToolError = (output: unknown): LookupErrorDetails => {
  const { error, statusCode } = (output ?? {}) as {
    error?: unknown;
    statusCode?: unknown;
  };

  return {
    toolError: TOOL_ERROR_KINDS.find((kind) => kind === error),
    statusCode: typeof statusCode === "number" ? statusCode : undefined,
  };
};
