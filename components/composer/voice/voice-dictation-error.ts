import { clientLog } from "@/lib/client-logger";

/** Which step of a dictation failed; the toast text depends on it. */
export type VoiceFailureKind = "microphone" | "session" | "stream";

/** A failed dictation, with the underlying error kept as `cause`. */
export class VoiceDictationError extends Error {
  readonly kind: VoiceFailureKind;

  constructor(kind: VoiceFailureKind, cause: unknown) {
    super(`Voice dictation failed at the ${kind} step`, { cause });
    this.name = "VoiceDictationError";
    this.kind = kind;
  }
}

/** Safe fields of an error for the client log: never a message, token or text. */
export const describeErrorForLog = (
  error: unknown
): { name: string; statusCode?: number; code?: string } => {
  if (typeof error !== "object" || error === null) {
    return { name: "unknown" };
  }
  const fields = new Map(Object.entries(error));
  const statusCode = fields.get("statusCode");
  const code = fields.get("code");

  return {
    name: "name" in error ? String(error.name) : "unknown",
    statusCode: typeof statusCode === "number" ? statusCode : undefined,
    code: typeof code === "string" ? code : undefined,
  };
};

/** Logs an unexpected failure of the voice feature with safe fields only. */
export const logVoiceError = (message: string, error: unknown): void => {
  clientLog.error(message, describeErrorForLog(error));
};
