"use client";

import { useCallback } from "react";
import useSWR, {
  type SWRConfiguration,
  type SWRResponse,
  useSWRConfig,
} from "swr";

import { api } from "@/client/shared/api/orpc-client";
import { EMAIL_PREFERENCES_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { EmailPreferencesDto } from "@/client/shared/api/types";

/** Reads the consent to the letters; `null` key while nobody needs it. */
export const useEmailPreferences = (
  isWanted: boolean,
  config?: SWRConfiguration<EmailPreferencesDto>
): SWRResponse<EmailPreferencesDto> =>
  useSWR<EmailPreferencesDto>(
    isWanted ? EMAIL_PREFERENCES_SWR_KEY : null,
    () => api.me.emailPreferences.get(),
    config
  );

export type SubscriptionChange = {
  isSubscribed: boolean;
  source: "verify_page" | "chat_banner" | "account";
  /** The version of the wording on screen; sent only when subscribing. */
  textVersion: string;
};

/** Saves an answer and hands the server's state to every screen that reads it. */
export const useSaveEmailSubscription = (): ((
  change: SubscriptionChange
) => Promise<void>) => {
  const { mutate } = useSWRConfig();

  return useCallback(
    async ({
      isSubscribed,
      source,
      textVersion,
    }: SubscriptionChange): Promise<void> => {
      const preferences = await api.me.emailPreferences.update({
        isSubscribed,
        source,
        ...(isSubscribed && { textVersion }),
      });
      await mutate(EMAIL_PREFERENCES_SWR_KEY, preferences, {
        revalidate: false,
      });
    },
    [mutate]
  );
};
