import {
  integrationAuthorizationRefusedDataSchema,
  integrationCompletionRefusedDataSchema,
  integrationForbiddenDataSchema,
  integrationTokenRefusedDataSchema,
} from "@/server/api/v1/_schemas/integration";

export const integrationForbiddenWithReason = {
  FORBIDDEN: {
    status: 403,
    message: "This action is not allowed.",
    data: integrationForbiddenDataSchema,
  },
} as const;

export const integrationTokenRefused = {
  BAD_REQUEST: {
    status: 400,
    message: "The request is not valid.",
    data: integrationTokenRefusedDataSchema,
  },
} as const;

export const integrationAuthorizationRefused = {
  BAD_REQUEST: {
    status: 400,
    message: "The request is not valid.",
    data: integrationAuthorizationRefusedDataSchema,
  },
} as const;

export const integrationCompletionRefused = {
  BAD_REQUEST: {
    status: 400,
    message: "The request is not valid.",
    data: integrationCompletionRefusedDataSchema,
  },
} as const;
