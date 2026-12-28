"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import {
  getApiErrorMessageKey,
  getApiErrorReason,
} from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { INTEGRATIONS_SWR_KEY } from "@/client/shared/api/swr-keys";
import { useTranslations } from "@/lib/i18n/translate";

export type IntegrationActions = {
  /** The service a request is running for. */
  busyProvider: string | null;
  connect: (provider: string) => Promise<void>;
  /** Resolves to true when the service is disconnected. */
  disconnect: (provider: string) => Promise<boolean>;
  /** Tells the user why a request failed. */
  showError: (error: unknown) => void;
};

export const useIntegrationActions = (): IntegrationActions => {
  const t = useTranslations("integrations");
  const tErrors = useTranslations("errors");
  const { mutate } = useSWRConfig();
  const [busyProvider, setBusyProvider] = useState<string | null>(null);

  const showError = (error: unknown): void => {
    if (getApiErrorReason(error) === "purchase_required") {
      toast.error(t("purchaseRequired"));
      return;
    }
    const key = getApiErrorMessageKey(error);
    if (key) {
      toast.error(tErrors(key));
    }
  };

  const connect = async (provider: string): Promise<void> => {
    setBusyProvider(provider);
    try {
      const { authorizationUrl } = await api.me.integrations.authorize({
        provider,
      });
      // The button stays busy: the page is about to be left.
      window.location.assign(authorizationUrl);
    } catch (error) {
      showError(error);
      setBusyProvider(null);
    }
  };

  const disconnect = async (provider: string): Promise<boolean> => {
    setBusyProvider(provider);
    try {
      await api.me.integrations.disconnect({ provider });
      await mutate(INTEGRATIONS_SWR_KEY);

      return true;
    } catch (error) {
      showError(error);

      return false;
    } finally {
      setBusyProvider(null);
    }
  };

  return { busyProvider, connect, disconnect, showError };
};
