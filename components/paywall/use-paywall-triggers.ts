"use client";

import { useEffect, useRef, useState } from "react";
import type { BillingBalanceDto } from "@/client/shared/api/types";
import { useStableCallback } from "@/hooks/use-stable-callback";
import {
  type BusyReason,
  getBusyReason,
  getTypingWaitMs,
  hasOpenOverlay,
} from "./paywall-busy";
import type { PaywallMemoryStore } from "./paywall-memory";
import {
  canOpenKeptCut,
  decideAfterAnswer,
  isVisitWindowDue,
  type PaywallTrigger,
  touchActivity,
} from "./paywall-rules";
import type { PaywallQuestion } from "./paywall-types";

const AFTER_ANSWER_DELAY_MS = 2000;
const AFTER_VISIT_DELAY_MS = 1000;
/** A key or a pointer is written down at most this often. */
const ACTIVITY_WRITE_INTERVAL_MS = 60 * 1000;

type EndedAnswer = { question: PaywallQuestion | null; isCut: boolean };

export type PaywallTriggers = {
  /** A window is due and waits out its delay. */
  isPending: boolean;
  /** Whether the user is in the middle of something right now. */
  isBusy: () => boolean;
  holdBanner: () => void;
  releaseBanner: () => void;
  reportBanner: (isShown: boolean) => void;
  reportAnswerEnd: (answer: EndedAnswer) => void;
  /** A new request is running: what the one before led to is dropped. */
  reportRequestStart: () => void;
  setBusy: (sourceId: string, isBusy: boolean) => void;
};

/**
 * When the window opens by itself: after an answer, at a new visit, and at
 * once when the balance cut an answer.
 */
export const usePaywallTriggers = ({
  userId,
  isEligible,
  isEligibilityKnown,
  memoryStore,
  isOpenRef,
  open,
  refreshBalance,
  getOpenChatId,
}: {
  userId: string | undefined;
  isEligible: boolean;
  /** False until it is known who may see the window. */
  isEligibilityKnown: boolean;
  memoryStore: PaywallMemoryStore;
  isOpenRef: { readonly current: boolean };
  open: (
    trigger: PaywallTrigger,
    question?: PaywallQuestion | null,
    freshBalance?: BillingBalanceDto
  ) => void;
  refreshBalance: () => Promise<BillingBalanceDto | undefined>;
  getOpenChatId: () => string | null;
}): PaywallTriggers => {
  const [isPending, setIsPending] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busySourcesRef = useRef(new Set<string>());
  const lastKeyAtRef = useRef(0);
  const lastWriteAtRef = useRef(0);
  const isBannerShownRef = useRef(false);
  /** This visit's own window has not been shown yet. */
  const isVisitPendingRef = useRef(false);
  /** An answer that ended before it was known who may see the window. */
  const keptAnswerRef = useRef<EndedAnswer | null>(null);
  /** Counts requests, to drop what was decided for an earlier one. */
  const requestCountRef = useRef(0);
  /** False once the chat is left: what comes back then shows nothing. */
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      clearTimeout(timerRef.current);
    };
  }, []);

  const readBusyReason = useStableCallback((): BusyReason | null =>
    getBusyReason({
      busySources: busySourcesRef.current,
      hasOverlay: hasOpenOverlay(),
      lastKeyAt: lastKeyAtRef.current,
      now: Date.now(),
    })
  );

  const isBusy = useStableCallback((): boolean => readBusyReason() !== null);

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
      let waitStartedAt: number | null = null;
      const attempt = (): void => {
        const trigger = decide();
        const reason = trigger && readBusyReason();
        if (reason) {
          const now = Date.now();
          waitStartedAt ??= now;
          const waitMs = getTypingWaitMs({
            reason,
            lastKeyAt: lastKeyAtRef.current,
            now,
            waitStartedAt,
          });
          if (waitMs !== null) {
            timerRef.current = setTimeout(attempt, waitMs);
            return;
          }
        }
        setIsPending(false);
        if (!trigger || reason) {
          return;
        }
        isVisitPendingRef.current = false;
        open(trigger);
      };
      timerRef.current = setTimeout(attempt, delayMs);
    }
  );

  /** True when this activity began a new visit. */
  const touch = useStableCallback((): boolean => {
    if (!(userId && isEligible)) {
      return false;
    }
    const now = Date.now();
    lastWriteAtRef.current = now;
    const { memory, isNewVisit } = touchActivity(memoryStore.read(userId), now);
    memoryStore.write(userId, memory);
    isVisitPendingRef.current ||= isNewVisit;

    return isNewVisit;
  });

  const checkVisit = useStableCallback(async (): Promise<void> => {
    if (!(userId && isVisitPendingRef.current)) {
      return;
    }
    const requestCount = requestCountRef.current;
    const fresh = await refreshBalance();
    if (!isMountedRef.current || requestCount !== requestCountRef.current) {
      return;
    }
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
    const requestCount = requestCountRef.current;
    const fresh = await refreshBalance();
    if (!isMountedRef.current || requestCount !== requestCountRef.current) {
      return;
    }
    if (!(userId && fresh?.spend)) {
      setIsPending(false);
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

  const reportBanner = useStableCallback((isShown: boolean) => {
    isBannerShownRef.current = isShown;
  });

  /**
   * Keeps the banner from appearing while a window can still be due. One that
   * is on screen already stays: hiding it would make the composer jump after
   * every answer.
   */
  const holdBanner = useStableCallback(() => {
    if (!(userId && isEligible) || isBannerShownRef.current) {
      return;
    }
    const memory = memoryStore.read(userId);
    const couldBeDue = decideAfterAnswer({
      memory,
      percent: 100,
      epoch: memory.epoch,
      isVisitPending: isVisitPendingRef.current,
      now: Date.now(),
    });
    if (couldBeDue) {
      setIsPending(true);
    }
  });

  const releaseBanner = useStableCallback(() => setIsPending(false));

  const followAnswer = useStableCallback(({ question, isCut }: EndedAnswer) => {
    touch();
    if (isCut) {
      cancelPending();
      // The heading says what is left: read it again under the window.
      refreshBalance();
      open("balance_empty", question);
      return;
    }
    checkAnswer();
  });

  /**
   * A cut answer that has waited: by now the user may have moved on, and the
   * balance the heading speaks of may not be here yet.
   */
  const followKeptCut = useStableCallback(
    async (question: PaywallQuestion | null): Promise<void> => {
      touch();
      const requestCount = requestCountRef.current;
      const fresh = await refreshBalance();
      if (!isMountedRef.current || requestCount !== requestCountRef.current) {
        return;
      }
      const canOpen = canOpenKeptCut({
        questionChatId: question?.chatId ?? null,
        openChatId: getOpenChatId(),
        isBusy: isBusy(),
      });
      if (fresh?.spend && canOpen) {
        open("balance_empty", question, fresh);
      }
    }
  );

  const reportAnswerEnd = useStableCallback((answer: EndedAnswer) => {
    if (isEligible) {
      followAnswer(answer);
      return;
    }
    if (!isEligibilityKnown) {
      keptAnswerRef.current = answer;
    }
    setIsPending(false);
  });

  const reportRequestStart = useStableCallback(() => {
    requestCountRef.current += 1;
    keptAnswerRef.current = null;
    // The key that sent the request is not typing.
    lastKeyAtRef.current = 0;
    cancelPending();
  });

  const setBusy = useStableCallback((sourceId: string, isOn: boolean) => {
    if (isOn) {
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
      // Only a return after a long pause is a visit: a click in the middle of
      // one reads no balance and opens nothing.
      if (
        now - lastWriteAtRef.current >= ACTIVITY_WRITE_INTERVAL_MS &&
        touch()
      ) {
        checkVisit();
      }
    };
    const handleVisibility = (): void => {
      if (document.visibilityState === "visible") {
        arrive();
      }
    };

    // The answer that has already ended goes first: a threshold it passed
    // wins over the visit's window.
    const kept = keptAnswerRef.current;
    keptAnswerRef.current = null;
    if (kept?.isCut) {
      followKeptCut(kept.question);
    } else if (kept) {
      followAnswer(kept);
    } else {
      arrive();
    }
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("keydown", noteActivity, true);
    window.addEventListener("pointerdown", noteActivity, true);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("keydown", noteActivity, true);
      window.removeEventListener("pointerdown", noteActivity, true);
      clearTimeout(timerRef.current);
      setIsPending(false);
    };
  }, [userId, isEligible, touch, checkVisit, followAnswer, followKeptCut]);

  useEffect(() => {
    if (isEligibilityKnown && !isEligible) {
      keptAnswerRef.current = null;
    }
  }, [isEligibilityKnown, isEligible]);

  return {
    isPending,
    isBusy,
    holdBanner,
    releaseBanner,
    reportBanner,
    reportAnswerEnd,
    reportRequestStart,
    setBusy,
  };
};
