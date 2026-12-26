import { integrationForbiddenDataSchema } from "@/server/api/v1/_schemas/integration";

export const integrationForbiddenWithReason = {
  FORBIDDEN: {
    status: 403,
    message: "This action is not allowed.",
    data: integrationForbiddenDataSchema,
  },
} as const;
