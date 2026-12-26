import {
  memoryBadRequestDataSchema,
  memoryConflictDataSchema,
  memoryForbiddenDataSchema,
  memoryNotFoundDataSchema,
} from "@/server/api/v1/_schemas/memory";

/** The errors of the memory endpoints that say why in `data.reason`. */

export const memoryForbiddenWithReason = {
  FORBIDDEN: {
    status: 403,
    message: "This action is not allowed.",
    data: memoryForbiddenDataSchema,
  },
} as const;

export const memoryBadRequestWithReason = {
  BAD_REQUEST: {
    status: 400,
    message: "The request cannot be accepted.",
    data: memoryBadRequestDataSchema,
  },
} as const;

export const memoryConflictWithReason = {
  CONFLICT: {
    status: 409,
    message: "The fact cannot be saved.",
    data: memoryConflictDataSchema,
  },
} as const;

export const memoryNotFoundWithReason = {
  NOT_FOUND: {
    status: 404,
    message: "Not found.",
    data: memoryNotFoundDataSchema,
  },
} as const;
