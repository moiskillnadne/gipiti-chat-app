"use client";

import { createContext, useContext, useEffect, useId } from "react";
import type { PaywallQuestion } from "./paywall-types";

/** What the chat tells the window. One identity for the life of the layout. */
export type PaywallActions = {
  /** An answer has stopped running: a window may be due. */
  holdBanner: () => void;
  /** The banner over the composer says whether it is on screen. */
  reportBanner: (isShown: boolean) => void;
  /** The answer that ended leads to no window. */
  releaseBanner: () => void;
  /** An answer has just ended in the open chat. */
  reportAnswerEnd: (input: {
    question: PaywallQuestion | null;
    isCut: boolean;
  }) => void;
  /** A request has started in the open chat. */
  reportRequestStart: () => void;
  /**
   * The balance refused a request. True: the window takes it, and today's
   * dialog stays closed.
   */
  openForRefusal: (input: {
    question: PaywallQuestion | null;
    /** For a window that turns out not to load. */
    showOldDialog: () => void;
  }) => boolean;
  openFromBanner: () => void;
  /** The user is doing something the window must not interrupt. */
  setBusy: (sourceId: string, isBusy: boolean) => void;
  /** The open chat and how to send its question again. Returns the undo. */
  registerChat: (chatId: string, retry: () => void) => () => void;
  /** The question of the open chat that has no answer yet, or null. */
  setWaitingQuestion: (questionId: string | null) => void;
};

/** What the banner over the composer says to an account that may see the window. */
export type PaywallBanner = {
  /** "999 ₽" */
  price: string;
  /** "в месяц" */
  per: string;
  /** The window is open or about to open: no banner then. */
  isHidden: boolean;
};

export const PaywallActionsContext = createContext<PaywallActions | null>(null);

export const PaywallBannerContext = createContext<PaywallBanner | null>(null);

/** Null outside the chat layout. */
export const usePaywallActions = (): PaywallActions | null =>
  useContext(PaywallActionsContext);

/** Null for today's banner: not eligible, unknown or no price. */
export const usePaywallBanner = (): PaywallBanner | null =>
  useContext(PaywallBannerContext);

export const useReportPaywallBusy = (isBusy: boolean): void => {
  const actions = usePaywallActions();
  const sourceId = useId();

  useEffect(() => {
    if (!(actions && isBusy)) {
      return;
    }
    actions.setBusy(sourceId, true);

    return () => actions.setBusy(sourceId, false);
  }, [actions, sourceId, isBusy]);
};
