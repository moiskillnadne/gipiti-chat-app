import { DOMAIN_API_ERROR_MESSAGE_KEYS } from "@/client/shared/api/domain-error-keys";
import type { ErrorMessage } from "@/client/shared/api/error-message";
import {
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
  isApiError,
} from "@/client/shared/api/errors";

/**
 * When the day's allowance starts over, as a time of day in the user's own
 * locale and time zone ("03:00" for a user in Moscow). `locale` and `timeZone`
 * are for tests; the browser's own are used otherwise.
 */
export const formatVoiceResetTime = (
  resetAtIso: string,
  { locale, timeZone }: { locale?: string; timeZone?: string } = {}
): string => {
  const resetAt = new Date(resetAtIso);
  if (Number.isNaN(resetAt.getTime())) {
    return "";
  }

  return resetAt.toLocaleTimeString(locale ?? "ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });
};

const readResetAt = (error: unknown): string | undefined => {
  if (!isApiError(error)) {
    return;
  }
  const { data } = error;
  if (typeof data !== "object" || data === null) {
    return;
  }
  const resetAt = new Map(Object.entries(data)).get("resetAt");

  return typeof resetAt === "string" ? resetAt : undefined;
};

/** True for the one refusal the user lifts themselves: the email is not verified. */
export const isUnverifiedEmailError = (error: unknown): boolean =>
  getApiErrorCode(error) === "FORBIDDEN" &&
  getApiErrorReason(error) === "email_not_verified";

/**
 * Which text to show when a voice session could not start. The refusals the
 * user can act on have their own text; everything else uses the code-based
 * texts. `null` means "show nothing" (the call was cancelled by the page).
 */
export const getVoiceErrorMessage = (
  error: unknown,
  options?: { locale?: string; timeZone?: string }
): ErrorMessage | null => {
  const code = getApiErrorCode(error);
  const reason = getApiErrorReason(error);
  const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;

  if (code === "TOO_MANY_REQUESTS" && reason === "daily_limit_reached") {
    const resetAt = readResetAt(error);

    return {
      key: keys.voiceDailyLimit,
      values: { time: resetAt ? formatVoiceResetTime(resetAt, options) : "" },
    };
  }
  if (code === "FORBIDDEN" && reason === "voice_unavailable") {
    return { key: keys.voiceUnavailable, values: {} };
  }
  if (isUnverifiedEmailError(error)) {
    return { key: keys.voiceEmailNotVerified, values: {} };
  }

  const genericKey = getApiErrorMessageKey(error);

  return genericKey === null ? null : { key: genericKey, values: {} };
};
