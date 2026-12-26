import { useCallback } from "react";

import { getApiErrorMessageKey } from "@/client/shared/api/errors";
import { getProjectLimitMessage } from "@/client/shared/api/project-error-message";
import { useTranslations } from "@/lib/i18n/translate";

/** The text of a failed project action: the general one unless it says more. */
export const useDescribeError = (): ((
  error: unknown,
  fallbackKey:
    | "api.projectCreateFailed"
    | "api.projectSaveFailed"
    | "api.projectDeleteFailed"
) => string) => {
  const tErrors = useTranslations("errors");

  return useCallback(
    (error, fallbackKey) => {
      const limitMessage = getProjectLimitMessage(error);
      if (limitMessage) {
        return tErrors(limitMessage.key, limitMessage.values);
      }
      const errorKey = getApiErrorMessageKey(error);

      return tErrors(
        errorKey === "api.UNAUTHORIZED" || errorKey === "api.network"
          ? errorKey
          : fallbackKey
      );
    },
    [tErrors]
  );
};
