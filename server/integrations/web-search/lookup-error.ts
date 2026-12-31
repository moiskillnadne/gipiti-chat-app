export type LookupErrorCode = "tool_error" | "no_tool_result";

/** A lookup that gave no results. `code` is safe to log; nothing else is. */
export class LookupError extends Error {
  code: LookupErrorCode;

  constructor(code: LookupErrorCode) {
    super(`Web lookup failed: ${code}`);
    this.name = "LookupError";
    this.code = code;
  }
}
