"use client";

import { useCallback, useState } from "react";
import { useSWRConfig } from "swr";
import {
  type ApiKeyFormError,
  getApiKeyFormError,
} from "@/client/shared/api/api-key-error-message";
import { api } from "@/client/shared/api/orpc-client";
import type { CreatedApiKeyDto } from "@/client/shared/api/types";
import type { CreateKeyRequest } from "../_lib/key-form";
import { revalidateApiKeys } from "./revalidate-api-keys";

export type CreateKeyResult =
  | { kind: "created"; created: CreatedApiKeyDto }
  | { kind: "failed"; error: ApiKeyFormError | null };

export type CreateApiKey = {
  isSubmitting: boolean;
  /**
   * Makes the key. The answer, with the one-time secret, goes to the caller
   * alone: it is never written to the SWR cache, storage or a log.
   */
  create: (request: CreateKeyRequest) => Promise<CreateKeyResult>;
};

export const useCreateApiKey = (): CreateApiKey => {
  const { mutate } = useSWRConfig();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const create = useCallback(
    async (request: CreateKeyRequest): Promise<CreateKeyResult> => {
      setIsSubmitting(true);
      try {
        const created = await api.me.apiKeys.create(request);
        // Reloads the list: the new key is in it, without its secret.
        revalidateApiKeys(mutate);

        return { kind: "created", created };
      } catch (error) {
        return { kind: "failed", error: getApiKeyFormError(error) };
      } finally {
        setIsSubmitting(false);
      }
    },
    [mutate]
  );

  return { isSubmitting, create };
};
