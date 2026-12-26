import { useCallback } from "react";

import { getApiErrorMessageKey } from "@/client/shared/api/errors";
import { getMemoryErrorMessage } from "@/client/shared/api/memory-error-message";
import { useTranslations } from "@/lib/i18n/translate";

export const useDescribeMemoryError = (): ((error: unknown) => string) => {
  const tErrors = useTranslations("errors");

  return useCallback(
    (error) => {
      const message = getMemoryErrorMessage(error);

      return message
        ? tErrors(message.key, message.values)
        : tErrors(getApiErrorMessageKey(error) ?? "api.network");
    },
    [tErrors]
  );
};
