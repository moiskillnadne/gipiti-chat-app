"use client";

import { useCallback, useContext, useState } from "react";
import { useSWRConfig } from "swr";

import { api } from "@/client/shared/api/orpc-client";
import { EMAIL_PREFERENCES_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { EmailPreferencesDto } from "@/client/shared/api/types";
import { usePaywallBanner } from "@/components/paywall/paywall-context";
import { useProject } from "@/contexts/project-context";
import { useBillingBalance } from "@/hooks/use-billing-balance";
import { readBrowserCookie } from "@/lib/chat/model-cookies";
import { clientLog } from "@/lib/client-logger";
import { CONSENT_TEXT_VERSIONS } from "@/lib/email-preferences/consent-text";
import {
  EDITION_NOTICE_COOKIE,
  isEditionNoticeDue,
} from "@/lib/legal/edition-notice";

import {
  type ConsentBannerPhase,
  isConsentBannerShown,
} from "./consent-banner-state";
import { EmptyNewChatContext } from "./empty-new-chat-context";
import {
  useEmailPreferences,
  useSaveEmailSubscription,
} from "./use-email-preferences";

export type ConsentBannerControls = {
  isVisible: boolean;
  phase: Exclude<ConsentBannerPhase, "closed">;
  email: string;
  accept: () => void;
  close: () => void;
};

const logFailure = (action: string, error: unknown): void => {
  clientLog.error(`[email-preferences] ${action} failed`, {
    errorName: error instanceof Error ? error.name : "unknown",
  });
};

/** The question about the letters above the composer of an empty new chat. */
export const useConsentBanner = ({
  isSpendBannerVisible,
}: {
  isSpendBannerVisible: boolean;
}): ConsentBannerControls => {
  const isNewChat = useContext(EmptyNewChatContext);
  const { currentProjectId } = useProject();
  const isEmptyNewChat = isNewChat && currentProjectId === null;
  const { data } = useEmailPreferences(isEmptyNewChat, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });
  const balance = useBillingBalance({
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  });
  const paywall = usePaywallBanner();
  const save = useSaveEmailSubscription();
  const { mutate } = useSWRConfig();
  const [phase, setPhase] = useState<ConsentBannerPhase>("question");
  // Decided once for the mounted chat: closing the notice must not make the
  // question jump in under the typing. It then waits for the next new chat.
  // Read in the browser only; a server render has no `data` to show it with.
  const [isEditionNoticeShown] = useState(
    () =>
      typeof document !== "undefined" &&
      isEditionNoticeDue(readBrowserCookie(EDITION_NOTICE_COOKIE), new Date())
  );

  const isVisible = isConsentBannerShown({
    phase,
    isEmptyNewChat,
    shouldOffer: data?.shouldOfferInChat === true,
    isBalanceRead: balance.data !== undefined || balance.error !== undefined,
    isSpendBannerVisible,
    isPaywallOpen: paywall?.isHidden === true,
    isEditionNoticeShown,
  });

  const accept = useCallback((): void => {
    setPhase("saving");
    save({
      isSubscribed: true,
      source: "chat_banner",
      textVersion: CONSENT_TEXT_VERSIONS.banner,
    })
      // Closed while the answer was on its way: it stays closed.
      .then(() =>
        setPhase((current) => (current === "closed" ? current : "done"))
      )
      .catch((error: unknown) => {
        logFailure("subscribe", error);
        setPhase((current) => (current === "closed" ? current : "error"));
      });
  }, [save]);

  const close = useCallback((): void => {
    setPhase("closed");
    // A saved answer is remembered by itself.
    if (phase === "done") {
      return;
    }
    mutate<EmailPreferencesDto>(
      EMAIL_PREFERENCES_SWR_KEY,
      (current) => current && { ...current, shouldOfferInChat: false },
      { revalidate: false }
    );
    api.me.emailPreferences
      .dismissBanner()
      .catch((error: unknown) => logFailure("dismiss", error));
  }, [phase, mutate]);

  return {
    isVisible,
    phase: phase === "closed" ? "question" : phase,
    email: data?.email ?? "",
    accept,
    close,
  };
};
