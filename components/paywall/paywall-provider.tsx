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

type LazyRootProps = PaywallRootProps & {
  /** The window's code did not arrive. */
  onUnavailable: () => void;
};

/** Stands in for such a window: the chat goes on as without one. */
function PaywallUnavailable({ onUnavailable }: LazyRootProps) {
  useEffect(() => {
    onUnavailable();
  }, [onUnavailable]);

  return null;
}

const LazyPaywallRoot = dynamic<LazyRootProps>(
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
  /** The window cannot be shown: the account is served as not eligible. */
  const [isUnavailable, setIsUnavailable] = useState(false);
  const data = usePaywallData({ userId, isRequested: isWanted });
  const isEligible = !isUnavailable && data.paywall?.isEligible === true;
  const windowState = usePaywallOpening({
    userId,
    memoryStore,
    balance: data.balance,
  });
  const { isOpen, isOpenRef, isRequested, request, open, reopen, close } =
    windowState;
  const chatRef = useRef<ActiveChat | null>(null);
  const getOpenChatId = useStableCallback(
    () => chatRef.current?.chatId ?? null
  );
  const triggers = usePaywallTriggers({
    userId,
    isEligible,
    isEligibilityKnown: isUnavailable || data.paywall !== undefined,
    memoryStore,
    isOpenRef,
    open,
    refreshBalance: data.refreshBalance,
    getOpenChatId,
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

  const [activeChatId, setActiveChatId] = useState<string | null>(null);

  /** What a refusal falls back to if the window turns out not to load. */
  const oldDialogRef = useRef<(() => void) | null>(null);
  const openForRefusal = useStableCallback(
    ({
      question,
      showOldDialog,
    }: Parameters<PaywallActions["openForRefusal"]>[0]): boolean => {
      if (!isEligible) {
        return false;
      }
      oldDialogRef.current = showOldDialog;
      open("balance_empty", question);
      data.refreshBalance();

      return true;
    }
  );
  const handleUnavailable = useStableCallback(() => {
    setIsUnavailable(true);
    close();
    oldDialogRef.current?.();
    oldDialogRef.current = null;
  });
  const [waitingQuestionId, setWaitingQuestionId] = useState<string | null>(
    null
  );
  // Typing and an open dialog keep a recovered payment from opening the window.
  const reopenWhenFree = useStableCallback((): boolean => {
    if (triggers.isBusy()) {
      return false;
    }
    reopen();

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
      reportRequestStart: triggers.reportRequestStart,
      openForRefusal,
      openFromBanner,
      setBusy: triggers.setBusy,
      registerChat,
      setWaitingQuestion: setWaitingQuestionId,
      holdBanner: triggers.holdBanner,
      releaseBanner: triggers.releaseBanner,
      reportBanner: triggers.reportBanner,
    }),
    [
      reportAnswerEnd,
      triggers.reportRequestStart,
      openForRefusal,
      openFromBanner,
      triggers.setBusy,
      registerChat,
      triggers.holdBanner,
      triggers.releaseBanner,
      triggers.reportBanner,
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
      {!isUnavailable && data.paywall?.isPreviewAllowed && (
        <Suspense fallback={null}>
          <PaywallPreviewParam onPreview={openPreview} />
        </Suspense>
      )}
      {!isUnavailable && isRequested && userId && (
        <LazyPaywallRoot
          activeChatId={activeChatId}
          data={data}
          isOpen={isOpen}
          key={userId}
          onClose={close}
          onGetAnswer={getAnswer}
          onReopen={reopenWhenFree}
          onResultWaiting={windowState.reportResultWaiting}
          onUnavailable={handleUnavailable}
          opening={windowState.opening}
          userId={userId}
          waitingQuestionId={waitingQuestionId}
        />
      )}
    </PaywallActionsContext.Provider>
  );
}
