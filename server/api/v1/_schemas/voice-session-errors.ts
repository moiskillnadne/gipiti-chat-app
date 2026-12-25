import {
  voiceBadAudioDataSchema,
  voiceForbiddenDataSchema,
  voiceTooLargeDataSchema,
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

export const voiceBadAudioWithReason = {
  BAD_REQUEST: {
    status: 400,
    message: "The request is not valid.",
    data: voiceBadAudioDataSchema,
  },
} as const;

export const voiceTooLargeWithReason = {
  PAYLOAD_TOO_LARGE: {
    status: 413,
    message: "The recording is too large.",
    data: voiceTooLargeDataSchema,
  },
} as const;
