"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { getApiKeyFormError } from "@/client/shared/api/api-key-error-message";
import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { useTranslations } from "@/lib/i18n/translate";
import { revalidateApiKeys } from "./revalidate-api-keys";

export type RevokeApiKey = {
  isRevoking: boolean;
  /** Resolves to `true` when the key is revoked (or was already gone). */
  revoke: (keyId: string, keyName: string) => Promise<boolean>;
};

export const useRevokeApiKey = (): RevokeApiKey => {
  const t = useTranslations("apiKeys.revoke");
  const tErrors = useTranslations("errors");
  const { mutate } = useSWRConfig();
  const [isRevoking, setIsRevoking] = useState(false);

  const revoke = useCallback(
    async (keyId: string, keyName: string): Promise<boolean> => {
      setIsRevoking(true);
      try {
        await api.me.apiKeys.revoke({ keyId });
      } catch (error) {
        // A key that is already gone is what the user asked for.
        if (getApiErrorCode(error) !== "NOT_FOUND") {
          const message = getApiKeyFormError(error)?.message;
          if (message) {
            toast.error(t("failed"), {
              description: tErrors(message.key, message.values),
            });
          }
          setIsRevoking(false);

          return false;
        }
      }
      setIsRevoking(false);
      toast.success(t("success", { name: keyName }));
      revalidateApiKeys(mutate);

      return true;
    },
    [mutate, t, tErrors]
  );

  return { isRevoking, revoke };
};
