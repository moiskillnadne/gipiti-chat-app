"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTranslations } from "@/lib/i18n/translate";
import type { RecoveredTopup } from "./run-topup-recovery-check";
import styles from "./top-up.module.css";
import type { TopupStage } from "./top-up-poll-outcome";
import {
  TopupAmountStage,
  TopupDeclined,
  TopupProcessing,
  TopupSuccess,
} from "./top-up-stages";
import { TopupUnconfirmed } from "./top-up-unconfirmed";
import { useTopupFlow } from "./use-topup-flow";

const DEFAULT_AMOUNT_MAJOR = 1000;

type TopUpDialogProps = {
  isOpen: boolean;
  /** Lower bound in MAJOR units; lowered for testers (matches the server). */
  minAmountMajor: number;
  /** The exponent of the balance's currency (2 for RUB), to send the amount in minor units. */
  minorUnits: number;
  onOpenChange: (open: boolean) => void;
  /** The top-up widget also offers SBP, T-Pay and SberPay. */
  hasAlternativePaymentMethods: boolean;
  /** The next payment still earns the invited friend's bonus. */
  hasFirstPaymentBonus: boolean;
  /** A payment found after a bank app: the dialog opens on its success screen. */
  recoveredTopup?: RecoveredTopup | null;
};

export function TopUpDialog({
  isOpen,
  minAmountMajor,
  minorUnits,
  onOpenChange,
  hasAlternativePaymentMethods,
  hasFirstPaymentBonus,
  recoveredTopup = null,
}: TopUpDialogProps) {
  const router = useRouter();
  const isMobile = useIsMobile();
  const t = useTranslations("auth.subscription.balance.topup");

  const {
    amount,
    stage,
    submitError,
    bonusQuoteMinor,
    bonusPromisedMinor,
    submit,
    retry,
    stopWaiting,
    recheck,
    reset,
  } = useTopupFlow({
    source: "account",
    isOpen,
    minAmountMajor,
    minorUnits,
    defaultAmountMajor: DEFAULT_AMOUNT_MAJOR,
    hasAlternativePaymentMethods,
    hasFirstPaymentBonus,
    recoveredTopup,
    // A widget the user only closed is not a declined payment.
    isCancelDeclined: false,
    // Re-render the server page so the balance behind the dialog is current.
    onBalanceChanged: () => router.refresh(),
  });

  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) {
        reset();
      }
      onOpenChange(open);
    },
    [onOpenChange, reset]
  );

  const closeDialog = useCallback(
    () => handleOpenChange(false),
    [handleOpenChange]
  );

  const handleStopWaiting = (): void => {
    // Before the widget reported a payment there is nothing to confirm.
    if (stopWaiting() === "abandoned") {
      closeDialog();
    }
  };

  const stageTitleKeys: Record<TopupStage["name"], string> = {
    amount: "title",
    processing: "processing.title",
    success: "success.title",
    declined: "declined.title",
    unconfirmed: "unconfirmed.title",
  };
  const stageTitle = t(stageTitleKeys[stage.name]);

  const contentClass = isMobile
    ? "top-auto bottom-0 left-0 w-full max-w-none translate-x-0 translate-y-0 rounded-t-[20px] rounded-b-none data-[state=open]:slide-in-from-bottom-full data-[state=closed]:slide-out-to-bottom-full"
    : "w-[432px] max-w-[calc(100vw-2rem)]";

  return (
    <Dialog onOpenChange={handleOpenChange} open={isOpen}>
      <DialogContent aria-describedby={undefined} className={contentClass}>
        <DialogTitle className="sr-only">{stageTitle}</DialogTitle>
        <div className={`${styles.body} ${isMobile ? styles.bodySheet : ""}`}>
          {stage.name === "amount" && (
            <TopupAmountStage
              amount={amount}
              bonusMinor={bonusQuoteMinor}
              isSubmitting={stage.isSubmitting}
              minAmountMajor={minAmountMajor}
              onClose={closeDialog}
              onSubmit={submit}
              submitError={submitError}
            />
          )}

          {stage.name === "processing" && (
            <TopupProcessing
              amountMajor={stage.amountMajor}
              onStopWaiting={handleStopWaiting}
            />
          )}

          {stage.name === "success" && (
            <TopupSuccess
              amountMajor={stage.amountMajor}
              balanceTotalMinor={stage.balanceTotalMinor}
              bonusMinor={bonusPromisedMinor}
              onDone={closeDialog}
            />
          )}

          {stage.name === "declined" && (
            <TopupDeclined
              amountMajor={stage.amountMajor}
              onClose={closeDialog}
              onRetry={retry}
            />
          )}

          {stage.name === "unconfirmed" && (
            <TopupUnconfirmed
              amountMajor={stage.amountMajor}
              cause={stage.cause}
              hasRechecked={stage.hasRechecked}
              isChecking={stage.isChecking}
              onClose={closeDialog}
              onRecheck={recheck}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
