"use client";

import { useState } from "react";

import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { signOutToLogin } from "@/components/sign-out-to-login";
import { useTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

export const useDisconnect = (refresh: () => Promise<void>) => {
  const t = useTranslations("account.security.methods");
  /** Kept after closing, so that the leaving dialog keeps its texts. */
  const [provider, setProvider] = useState<ExternalProviderId | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  /** The list was stale: this turned out to be the only way in. */
  const [refused, setRefused] = useState<ExternalProviderId | null>(null);

  const open = (next: ExternalProviderId): void => {
    setProvider(next);
    setErrorText(null);
    setRefused(null);
    setIsOpen(true);
  };

  const confirm = async (): Promise<void> => {
    if (!provider || isPending) {
      return;
    }
    setIsPending(true);
    setErrorText(null);
    try {
      await api.me.signInMethods.disconnect({ provider });
      await refresh();
      setIsOpen(false);
    } catch (error) {
      const code = getApiErrorCode(error);
      if (code === "UNAUTHORIZED") {
        await signOutToLogin();
      } else if (code === "CONFLICT") {
        await refresh();
        setRefused(provider);
        setIsOpen(false);
      } else {
        setErrorText(t("disconnectFailed"));
      }
    } finally {
      setIsPending(false);
    }
  };

  return {
    provider,
    isOpen,
    isPending,
    errorText,
    refused,
    open,
    confirm,
    close: (): void => setIsOpen(false),
  };
};
