"use client";

import { useRef, useState } from "react";
import { track } from "@/client/shared/analytics/analytics";
import type { BillingBalanceDto } from "@/client/shared/api/types";
import { useStableCallback } from "@/hooks/use-stable-callback";
import type { PaywallMemoryStore } from "./paywall-memory";
import { readPaymentMarker } from "./paywall-payment-marker";
import { markShown, type PaywallTrigger } from "./paywall-rules";
import type {
  PaywallOpening,
  PaywallPreview,
  PaywallQuestion,
} from "./paywall-types";

const PREVIEW_TRIGGERS: Record<PaywallPreview, PaywallTrigger> = {
  "50": "threshold_50",
  "75": "threshold_75",
  empty: "balance_empty",
};

export type PaywallOpeningState = {
  opening: PaywallOpening | null;
  isOpen: boolean;
  /** Read at the moment of a decision, before a re-render. */
  isOpenRef: { readonly current: boolean };
  /** The window's code has to be on the page. */
  isRequested: boolean;
  request: () => void;
  /** A new opening: remembered, and reported unless a payment is held. */
  open: (trigger: PaywallTrigger, question?: PaywallQuestion | null) => void;
  /** A tester's look at one state: nothing is remembered or reported. */
  openPreview: (preview: PaywallPreview) => void;
  /** The same window again, to show where a payment stands. */
  reopen: () => void;
  close: () => void;
};

/** The one window: whether it is open and why. */
export const usePaywallOpening = ({
  userId,
  memoryStore,
  balance,
}: {
  userId: string | undefined;
  memoryStore: PaywallMemoryStore;
  balance: BillingBalanceDto | undefined;
}): PaywallOpeningState => {
  const [opening, setOpening] = useState<PaywallOpening | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isRequested, setIsRequested] = useState(false);
  const isOpenRef = useRef(false);

  const show = (next: PaywallOpening): void => {
    isOpenRef.current = true;
    setOpening(next);
    setIsOpen(true);
    setIsRequested(true);
  };

  const open = useStableCallback(
    (trigger: PaywallTrigger, question: PaywallQuestion | null = null) => {
      if (!userId) {
        return;
      }
      if (isOpenRef.current) {
        // A refusal while the window is open: it now speaks of the refusal.
        if (trigger === "balance_empty") {
          setOpening((current) => current && { ...current, trigger, question });
        }
        return;
      }
      const memory = memoryStore.read(userId);
      const percent = balance?.spend?.spentPercent ?? 0;
      // It opens on that payment, not on a price.
      const isHeld = Boolean(readPaymentMarker(userId)?.intentId);
      const marked = markShown(memory, {
        isCounted: !isHeld,
        percent,
        epoch: balance?.spend?.epochKey ?? memory.epoch,
        now: Date.now(),
      });
      memoryStore.write(userId, marked);
      if (!isHeld) {
        track("paywall_shown", {
          surface: "window",
          trigger,
          showNumber: marked.showCount,
          spentPercent: percent,
        });
      }
      show({
        trigger,
        showNumber: isHeld ? 0 : marked.showCount,
        preview: null,
        question,
      });
    }
  );

  const openPreview = useStableCallback((preview: PaywallPreview) => {
    show({
      trigger: PREVIEW_TRIGGERS[preview],
      showNumber: 0,
      preview,
      question: null,
    });
  });

  const reopen = useStableCallback(() => {
    // Only a recovered payment reopens it: no events for this one.
    show({
      ...(opening ?? { trigger: "banner", preview: null, question: null }),
      showNumber: 0,
    });
  });

  const close = useStableCallback(() => {
    isOpenRef.current = false;
    setIsOpen(false);
  });

  const request = useStableCallback(() => setIsRequested(true));

  return {
    opening,
    isOpen,
    isOpenRef,
    isRequested,
    request,
    open,
    openPreview,
    reopen,
    close,
  };
};
