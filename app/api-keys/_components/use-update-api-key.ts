"use client";

import { useCallback, useState } from "react";
import { useSWRConfig } from "swr";
import {
  type ApiKeyFormError,
  getApiKeyFormError,
} from "@/client/shared/api/api-key-error-message";
import { api } from "@/client/shared/api/orpc-client";
import type { UpdateKeyPatch } from "../_lib/key-form";
import { revalidateApiKeys } from "./revalidate-api-keys";

export type UpdateKeyResult =
  | { kind: "updated" }
  | { kind: "failed"; error: ApiKeyFormError | null };

export type UpdateApiKey = {
  isSaving: boolean;
  update: (keyId: string, patch: UpdateKeyPatch) => Promise<UpdateKeyResult>;
};

export const useUpdateApiKey = (): UpdateApiKey => {
  const { mutate } = useSWRConfig();
  const [isSaving, setIsSaving] = useState(false);

  const update = useCallback(
    async (keyId: string, patch: UpdateKeyPatch): Promise<UpdateKeyResult> => {
      setIsSaving(true);
      try {
        await api.me.apiKeys.update({ keyId, ...patch });
        revalidateApiKeys(mutate);

        return { kind: "updated" };
      } catch (error) {
        return { kind: "failed", error: getApiKeyFormError(error) };
      } finally {
        setIsSaving(false);
      }
    },
    [mutate]
  );

  return { isSaving, update };
};
