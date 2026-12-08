/** A field path or error code worth logging: short, no spaces, no markup. */
const SAFE_IDENTIFIER = /^[A-Za-z0-9_.:[\]-]{1,100}$/;

const MAX_ERROR_BODY_CHARS = 64 * 1024;

export type ErrorFields = {
  errorCode: string | null;
  errorParam: string | null;
};

const NO_FIELDS: ErrorFields = { errorCode: null, errorParam: null };

const asSafeIdentifier = (value: unknown): string | null =>
  typeof value === "string" && SAFE_IDENTIFIER.test(value) ? value : null;

/**
 * The `error.code` and `error.param` of an error answer in the OpenAI shape,
 * read from a clone so the answer itself still goes to the client. Only short
 * identifiers are kept: a message, or a value that may carry the client's
 * input, never reaches the log. Never throws.
 */
export const readErrorFields = async (
  response: Response
): Promise<ErrorFields> => {
  if (response.ok) {
    return NO_FIELDS;
  }
  try {
    const text = await response.clone().text();
    if (text.length > MAX_ERROR_BODY_CHARS) {
      return NO_FIELDS;
    }
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) {
      return NO_FIELDS;
    }
    const { error } = parsed as { error?: unknown };
    if (typeof error !== "object" || error === null) {
      return NO_FIELDS;
    }
    const { code, param } = error as { code?: unknown; param?: unknown };

    return {
      errorCode: asSafeIdentifier(code),
      errorParam: asSafeIdentifier(param),
    };
  } catch {
    return NO_FIELDS;
  }
};
