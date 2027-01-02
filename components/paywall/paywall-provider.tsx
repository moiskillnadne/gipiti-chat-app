"use client";

import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import {
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { clientLog } from "@/lib/client-logger";
import {
  type PaywallActions,
  PaywallActionsContext,
  type PaywallBanner,
  PaywallBannerContext,
} from "./paywall-context";
import { createPaywallMemoryStore } from "./paywall-memory";
import { readPaymentMarker } from "./paywall-payment-marker";
import { PaywallPreviewParam } from "./paywall-preview-param";
import type { PaywallRootProps } from "./paywall-root";
import { buildOfferTexts } from "./paywall-texts";
import type { PaywallPreview } from "./paywall-types";
import { usePaywallData } from "./use-paywall-data";
import { usePaywallOpening } from "./use-paywall-opening";
import { usePaywallTriggers } from "./use-paywall-triggers";

/** From this share spent the window's code is fetched ahead. */
const PRELOAD_PERCENT = 50;

const loadRoot = () => import("./paywall-root");

/** Stands in for a window whose code did not arrive: the chat goes on. */
function PaywallUnavailable({ onClose }: PaywallRootProps) {
  useEffect(() => {
    onClose();
  }, [onClose]);

  return null;
}

const LazyPaywallRoot = dynamic<PaywallRootProps>(
  () =>
    loadRoot()
      .then((module) => module.PaywallRoot)
      .catch((error: unknown) => {
        clientLog.error("[Paywall] Could not load the window", {
          message: error instanceof Error ? error.name : "unknown",
        });

        return PaywallUnavailable;
      }),
  { ssr: false }
);

type ActiveChat = { chatId: string; retry: () => void };

/**
 * The payment window of the chat layout: one for every chat. It asks once who
 * may see it; until then, and for everyone else, the chat is as it was.
 */
export function PaywallProvider({ children }: { children: ReactNode }) {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  const [memoryStore] = useState(() => createPaywallMemoryStore());
  const [isWanted, setIsWanted] = useState(false);
  const data = usePaywallData({ userId, isRequested: isWanted });
  const isEligible = data.paywall?.isEligible === true;
  const windowState = usePaywallOpening({
    userId,
    memoryStore,
    balance: data.balance,
  });
  const { isOpen, isOpenRef, isRequested, request, open, reopen, close } =
    windowState;
  const triggers = usePaywallTriggers({
    userId,
    isEligible,
    memoryStore,
    isOpenRef,
    open,
    refreshBalance: data.refreshBalance,
  });

  useEffect(() => {
    if (isRequested) {
      setIsWanted(true);
    }
  }, [isRequested]);

  // A payment started here before a reload: mount its flows again.
  useEffect(() => {
    if (userId && readPaymentMarker(userId)) {
      request();
    }
  }, [userId, request]);

  const percent = data.balance?.spend?.spentPercent ?? 0;
  useEffect(() => {
    if (isEligible && percent >= PRELOAD_PERCENT) {
      loadRoot().catch(() => {
        // The window loads it again, and handles a failure there.
      });
    }
  }, [isEligible, percent]);

  const chatRef = useRef<ActiveChat | null>(null);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);

  const openForRefusal = useStableCallback((chatId: string): boolean => {
    if (!isEligible) {
      return false;
    }
    open("balance_empty", chatId);
    data.refreshBalance();

    return true;
  });
  const openFromBanner = useStableCallback(() => open("banner"));
  const registerChat = useStableCallback(
    (chatId: string, retry: () => void) => {
      const chat = { chatId, retry };
      chatRef.current = chat;
      setActiveChatId(chatId);

      return () => {
        if (chatRef.current === chat) {
          chatRef.current = null;
          setActiveChatId(null);
        }
      };
    }
  );
  const getAnswer = useStableCallback(() => chatRef.current?.retry());
  const openPreview = useStableCallback((preview: PaywallPreview) => {
    windowState.openPreview(preview);
  });

  const reportAnswerEnd = useStableCallback(triggers.reportAnswerEnd);
  const actions = useMemo<PaywallActions>(
    () => ({
      reportAnswerEnd,
      openForRefusal,
      openFromBanner,
      setBusy: triggers.setBusy,
      registerChat,
    }),
    [
      reportAnswerEnd,
      openForRefusal,
      openFromBanner,
      triggers.setBusy,
      registerChat,
    ]
  );

  const texts =
    isEligible && data.offerState.name === "ready"
      ? buildOfferTexts(data.offerState.offer)
      : null;
  const price = texts?.price;
  const per = texts?.per;
  const isHidden = isOpen || triggers.isPending;
  const banner = useMemo<PaywallBanner | null>(
    () => (price && per ? { price, per, isHidden } : null),
    [price, per, isHidden]
  );

  return (
    <PaywallActionsContext.Provider value={actions}>
      <PaywallBannerContext.Provider value={banner}>
        {children}
      </PaywallBannerContext.Provider>
      {data.paywall?.isPreviewAllowed && (
        <Suspense fallback={null}>
          <PaywallPreviewParam onPreview={openPreview} />
        </Suspense>
      )}
      {isRequested && userId && (
        <LazyPaywallRoot
          activeChatId={activeChatId}
          data={data}
          isOpen={isOpen}
          key={userId}
          onClose={close}
          onGetAnswer={getAnswer}
          onReopen={reopen}
          opening={windowState.opening}
          userId={userId}
        />
      )}
    </PaywallActionsContext.Provider>
  );
}
