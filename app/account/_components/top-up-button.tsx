"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { PlusIcon } from "@/components/billing/icons";
import type { RecoveredTopup } from "./run-topup-recovery-check";
import { TopUpDialog } from "./top-up-dialog";
import { muteStoredTopupOf } from "./top-up-recovery";
import { TopUpUnpaidNotice } from "./top-up-unpaid-notice";
import { useTopupRecovery } from "./use-topup-recovery";
import { useUnpaidTopup } from "./use-unpaid-topup";

type TopUpButtonProps = {
  /** Lower bound in MAJOR units; lowered for testers (matches the server). */
  minAmountMajor: number;
  /** The exponent of the balance's currency. */
  minorUnits: number;
  /** The top-up widget also offers SBP, T-Pay and SberPay. */
  hasAlternativePaymentMethods: boolean;
  /** The next payment still earns the invited friend's bonus. */
  hasFirstPaymentBonus: boolean;
  className: string;
  label: string;
};

/**
 * Entry point for one-time top-ups; a top-up needs no subscription. Under the
 * button stands the reminder of a payment left unconfirmed: it arrives late, so
 * it must not move the button.
 */
export function TopUpButton({
  minAmountMajor,
  minorUnits,
  hasAlternativePaymentMethods,
  hasFirstPaymentBonus,
  className,
  label,
}: TopUpButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [recoveredTopup, setRecoveredTopup] = useState<RecoveredTopup | null>(
    null
  );
  const [retryAmountMajor, setRetryAmountMajor] = useState<number | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  const isOpenRef = useRef(isOpen);
  useLayoutEffect(() => {
    isOpenRef.current = isOpen;
  });
  const openDialog = (amountMajor: number | null): void => {
    setRetryAmountMajor(amountMajor);
    setIsOpen(true);
  };
  const showSuccess = (recovered: RecoveredTopup): void => {
    // A second guard: the hook already drops a result for an open dialog.
    if (isOpenRef.current) {
      return;
    }
    setRecoveredTopup(recovered);
    setIsOpen(true);
  };
  const card = useUnpaidTopup({
    buttonRef,
    regionRef,
    isDialogOpenRef: isOpenRef,
    onPaid: showSuccess,
    onPay: openDialog,
  });
  const { unpaidTopup } = card;
  useTopupRecovery({
    source: "account",
    isDialogOpen: isOpen,
    onRecovered: (recovered) => {
      card.remove();
      showSuccess(recovered);
    },
    onUnconfirmed: card.show,
    onNothingToRemind: card.withdraw,
    isReminding: unpaidTopup !== null,
  });
  const hideUnpaid = (intentId: string): void => {
    muteStoredTopupOf(intentId);
    card.remove();
    // The pressed button leaves with the card.
    buttonRef.current?.focus();
  };
  const handleOpenChange = (open: boolean): void => {
    if (!open) {
      setRecoveredTopup(null);
      setRetryAmountMajor(null);
    }
    setIsOpen(open);
  };

  return (
    <>
      <button
        // Without it the icon's title is read as part of a custom label.
        aria-label={label}
        className={className}
        onClick={() => {
          card.remove();
          openDialog(null);
        }}
        ref={buttonRef}
        type="button"
      >
        <PlusIcon />
        {label}
      </button>
      {/* Mounted before the card, so that its arrival is announced. */}
      <div
        aria-live="polite"
        className={unpaidTopup ? undefined : "sr-only"}
        ref={regionRef}
      >
        {unpaidTopup && (
          <TopUpUnpaidNotice
            amountMajor={unpaidTopup.amountMajor}
            isChecking={card.isChecking}
            onHide={() => hideUnpaid(unpaidTopup.intentId)}
            onRetry={() => card.retry(unpaidTopup)}
          />
        )}
      </div>
      <TopUpDialog
        hasAlternativePaymentMethods={hasAlternativePaymentMethods}
        hasFirstPaymentBonus={hasFirstPaymentBonus}
        initialAmountMajor={retryAmountMajor}
        isOpen={isOpen}
        minAmountMajor={minAmountMajor}
        minorUnits={minorUnits}
        onOpenChange={handleOpenChange}
        recoveredTopup={recoveredTopup}
        returnFocusRef={buttonRef}
      />
    </>
  );
}
