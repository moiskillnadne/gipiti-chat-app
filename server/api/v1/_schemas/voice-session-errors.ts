import {
  voiceForbiddenDataSchema,
  voiceTooManyRequestsDataSchema,
} from "@/server/api/v1/_schemas/voice-session";

/** The errors of the voice session endpoints that say why in `data.reason`. */

export const voiceForbiddenWithReason = {
  FORBIDDEN: {
    status: 403,
    message: "This action is not allowed.",
    data: voiceForbiddenDataSchema,
  },
} as const;

export const voiceTooManyRequestsWithReason = {
  TOO_MANY_REQUESTS: {
    status: 429,
    message: "Too many requests. Try again later.",
    data: voiceTooManyRequestsDataSchema,
  },
} as const;
