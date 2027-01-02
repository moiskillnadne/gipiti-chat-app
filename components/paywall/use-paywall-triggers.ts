"use client";

import { useEffect, useRef, useState } from "react";
import type { BillingBalanceDto } from "@/client/shared/api/types";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { isUserBusy } from "./paywall-busy";
import type { PaywallMemoryStore } from "./paywall-memory";
import {
  decideAfterAnswer,
  isVisitWindowDue,
  type PaywallTrigger,
  touchActivity,
} from "./paywall-rules";

const AFTER_ANSWER_DELAY_MS = 2000;
const AFTER_VISIT_DELAY_MS = 1000;
/** A key or a pointer is written down at most this often. */
const ACTIVITY_WRITE_INTERVAL_MS = 60 * 1000;

export type PaywallTriggers = {
  /** A window is due and waits out its delay. */
  isPending: boolean;
  reportAnswerEnd: (input: { chatId: string; isCut: boolean }) => void;
  setBusy: (sourceId: string, isBusy: boolean) => void;
};

/**
 * When the window opens by itself: after an answer, at a new visit, and at
 * once when the balance cut an answer.
 */
export const usePaywallTriggers = ({
  userId,
  isEligible,
  memoryStore,
  isOpenRef,
  open,
  refreshBalance,
}: {
  userId: string | undefined;
  isEligible: boolean;
  memoryStore: PaywallMemoryStore;
  isOpenRef: { readonly current: boolean };
  open: (trigger: PaywallTrigger, questionChatId?: string | null) => void;
  refreshBalance: () => Promise<BillingBalanceDto | undefined>;
}): PaywallTriggers => {
  const [isPending, setIsPending] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busySourcesRef = useRef(new Set<string>());
  const lastKeyAtRef = useRef(0);
  const lastWriteAtRef = useRef(0);
  /** This visit's own window has not been shown yet. */
  const isVisitPendingRef = useRef(false);

  const cancelPending = useStableCallback(() => {
    clearTimeout(timerRef.current);
    setIsPending(false);
  });

  /** Shows what `decide` still says once the delay is over, if free to. */
  const openAfter = useStableCallback(
    (delayMs: number, decide: () => PaywallTrigger | null) => {
      cancelPending();
      if (!decide() || isOpenRef.current) {
        return;
      }
      setIsPending(true);
      timerRef.current = setTimeout(() => {
        setIsPending(false);
        const trigger = decide();
        const isBusy = isUserBusy({
          busySources: busySourcesRef.current,
          lastKeyAt: lastKeyAtRef.current,
          now: Date.now(),
        });
        if (!trigger || isBusy) {
          return;
        }
        isVisitPendingRef.current = false;
        open(trigger);
      }, delayMs);
    }
  );

  const touch = useStableCallback((): void => {
    if (!(userId && isEligible)) {
      return;
    }
    const now = Date.now();
    lastWriteAtRef.current = now;
    const { memory, isNewVisit } = touchActivity(memoryStore.read(userId), now);
    memoryStore.write(userId, memory);
    isVisitPendingRef.current ||= isNewVisit;
  });

  const checkVisit = useStableCallback(async (): Promise<void> => {
    if (!(userId && isVisitPendingRef.current)) {
      return;
    }
    const fresh = await refreshBalance();
    openAfter(AFTER_VISIT_DELAY_MS, () =>
      isVisitPendingRef.current &&
      isVisitWindowDue({
        memory: memoryStore.read(userId),
        percent: fresh?.spend?.spentPercent ?? 0,
        now: Date.now(),
      })
        ? "visit"
        : null
    );
  });

  const checkAnswer = useStableCallback(async (): Promise<void> => {
    const fresh = await refreshBalance();
    if (!(userId && fresh?.spend)) {
      return;
    }
    const { spentPercent, epochKey } = fresh.spend;
    openAfter(AFTER_ANSWER_DELAY_MS, () =>
      decideAfterAnswer({
        memory: memoryStore.read(userId),
        percent: spentPercent,
        epoch: epochKey,
        isVisitPending: isVisitPendingRef.current,
        now: Date.now(),
      })
    );
  });

  const reportAnswerEnd = useStableCallback(
    ({ chatId, isCut }: { chatId: string; isCut: boolean }) => {
      if (!isEligible) {
        return;
      }
      touch();
      if (isCut) {
        cancelPending();
        // The heading says what is left: read it again under the window.
        refreshBalance();
        open("balance_empty", chatId);
        return;
      }
      checkAnswer();
    }
  );

  const setBusy = useStableCallback((sourceId: string, isBusy: boolean) => {
    if (isBusy) {
      busySourcesRef.current.add(sourceId);
    } else {
      busySourcesRef.current.delete(sourceId);
    }
  });

  useEffect(() => {
    if (!(userId && isEligible)) {
      return;
    }
    const arrive = (): void => {
      touch();
      checkVisit();
    };
    const noteActivity = (event: Event): void => {
      const now = Date.now();
      if (event.type === "keydown") {
        lastKeyAtRef.current = now;
      }
      if (now - lastWriteAtRef.current >= ACTIVITY_WRITE_INTERVAL_MS) {
        arrive();
      }
    };
    const handleVisibility = (): void => {
      if (document.visibilityState === "visible") {
        arrive();
      }
    };

    arrive();
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("keydown", noteActivity, true);
    window.addEventListener("pointerdown", noteActivity, true);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("keydown", noteActivity, true);
      window.removeEventListener("pointerdown", noteActivity, true);
      clearTimeout(timerRef.current);
    };
  }, [userId, isEligible, touch, checkVisit]);

  return { isPending, reportAnswerEnd, setBusy };
};
