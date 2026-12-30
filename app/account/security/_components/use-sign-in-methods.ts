"use client";

import useSWR from "swr";

import { api } from "@/client/shared/api/orpc-client";
import { SIGN_IN_METHODS_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { SignInMethodsDto } from "@/client/shared/api/types";

/** `initial` is the server's read; null when it failed. */
export const useSignInMethods = (initial: SignInMethodsDto | null) => {
  const { data, error, isValidating, mutate } = useSWR(
    SIGN_IN_METHODS_SWR_KEY,
    () => api.me.signInMethods.list(),
    { fallbackData: initial ?? undefined }
  );

  return {
    methods: data,
    hasFailed: !data && error !== undefined && !isValidating,
    /** Stays true while a failed read is retried. */
    isUnread: !data && error !== undefined,
    refresh: async (): Promise<void> => {
      await mutate();
    },
  };
};
