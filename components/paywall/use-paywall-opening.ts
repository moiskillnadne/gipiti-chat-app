"use client";

import { useRef, useState } from "react";
import { track } from "@/client/shared/analytics/analytics";
import type { BillingBalanceDto } from "@/client/shared/api/types";
import { useStableCallback } from "@/hooks/use-stable-callback";
import type { PaywallMemoryStore } from "./paywall-memory";
import { markShown, type PaywallTrigger } from "./paywall-rules";
import type { PaywallOpening, PaywallPreview } from "./paywall-types";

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
  /** A new opening: remembered and reported. */
  open: (trigger: PaywallTrigger, questionChatId?: string | null) => void;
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
    (trigger: PaywallTrigger, questionChatId: string | null = null) => {
      if (!userId) {
        return;
      }
      if (isOpenRef.current) {
        // A refusal while the window is open: it now speaks of the refusal.
        if (trigger === "balance_empty") {
          setOpening(
            (current) => current && { ...current, trigger, questionChatId }
          );
        }
        return;
      }
      const memory = memoryStore.read(userId);
      const percent = balance?.spend?.spentPercent ?? 0;
      const marked = markShown(memory, {
        percent,
        epoch: balance?.spend?.epochKey ?? memory.epoch,
        now: Date.now(),
      });
      memoryStore.write(userId, marked);
      track("paywall_shown", {
        surface: "window",
        trigger,
        showNumber: marked.showCount,
        spentPercent: percent,
      });
      show({
        trigger,
        showNumber: marked.showCount,
        preview: null,
        questionChatId,
      });
    }
  );

  const openPreview = useStableCallback((preview: PaywallPreview) => {
    show({
      trigger: PREVIEW_TRIGGERS[preview],
      showNumber: 0,
      preview,
      questionChatId: null,
    });
  });

  const reopen = useStableCallback(() => {
    show(
      opening ?? {
        trigger: "banner",
        showNumber: userId ? memoryStore.read(userId).showCount : 0,
        preview: null,
        questionChatId: null,
      }
    );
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
