import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { addIntegrationRequest } from "@/server/modules/integrations/queries/requests";
import { INVISIBLE_PATTERN } from "@/server/modules/integrations/tool-definitions";

/** The width of `IntegrationRequest.service_name`, in characters. */
export const MAX_SERVICE_NAME_LENGTH = 120;

// Removed as invisible controls, a lone one of these would glue two words.
const LINE_BREAK_PATTERN = /[\t\n\v\f\r\u0085]/g;
const LETTER_OR_DIGIT_PATTERN = /[\p{L}\p{N}]/u;

/**
 * A name as it is stored: one line, single spaces, no invisible characters.
 * Null when nothing with a letter or a digit is left, or it is too long.
 */
export const normalizeServiceName = (rawName: string): string | null => {
  const name = rawName
    // A letter and its mark as one character: «й» typed in two parts.
    .normalize("NFC")
    .replace(LINE_BREAK_PATTERN, " ")
    .replace(INVISIBLE_PATTERN, "")
    .replace(/\s+/g, " ")
    .trim();
  // Counted in code points, as the database counts.
  const isAccepted =
    LETTER_OR_DIGIT_PATTERN.test(name) &&
    [...name].length <= MAX_SERVICE_NAME_LENGTH;

  return isAccepted ? name : null;
};

/**
 * A request that could not be stored. It carries nothing of the original
 * error: a failed query's message lists its values, the typed name among them.
 */
export class IntegrationRequestWriteError extends Error {
  constructor(failure: unknown) {
    const { errorName, sqlState } = describeErrorSafely(failure);
    super(
      `Could not store an integration request: ${errorName}, SQLSTATE ${sqlState ?? "none"}`
    );
    this.name = "IntegrationRequestWriteError";
  }
}

export type RequestIntegrationResult = {
  kind: "recorded" | "invalid_name" | "rate_limited";
};

/** A user asks for a service that is not among the integrations. */
export const requestIntegration = async ({
  userId,
  serviceName,
  isWithinLimit,
}: {
  userId: string;
  serviceName: string;
  /** Asked only for a name that can be stored. */
  isWithinLimit: () => Promise<boolean>;
}): Promise<RequestIntegrationResult> => {
  const name = normalizeServiceName(serviceName);
  if (!name) {
    return { kind: "invalid_name" };
  }
  if (!(await isWithinLimit())) {
    return { kind: "rate_limited" };
  }
  try {
    await addIntegrationRequest(userId, name);
  } catch (error) {
    throw new IntegrationRequestWriteError(error);
  }

  return { kind: "recorded" };
};
