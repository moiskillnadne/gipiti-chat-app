"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { PlusIcon } from "@/components/billing/icons";
import type {
  RecoveredTopup,
  UnconfirmedTopup,
} from "./run-topup-recovery-check";
import { TopUpDialog } from "./top-up-dialog";
import { muteStoredTopupOf } from "./top-up-recovery";
import { TopUpUnpaidNotice } from "./top-up-unpaid-notice";
import { useTopupRecovery } from "./use-topup-recovery";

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
 * Entry point for one-time top-ups; a top-up needs no subscription. Above the
 * button stands the reminder of a payment left unconfirmed.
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
  const [unpaidTopup, setUnpaidTopup] = useState<UnconfirmedTopup | null>(null);
  const [retryAmountMajor, setRetryAmountMajor] = useState<number | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const isOpenRef = useRef(isOpen);
  useLayoutEffect(() => {
    isOpenRef.current = isOpen;
  });
  useTopupRecovery({
    source: "account",
    isDialogOpen: isOpen,
    onRecovered: (recovered) => {
      // A second guard: the hook already drops a result for an open dialog.
      if (isOpenRef.current) {
        return;
      }
      setRecoveredTopup(recovered);
      setUnpaidTopup(null);
      setIsOpen(true);
    },
    onUnconfirmed: setUnpaidTopup,
  });
  const openDialog = (amountMajor: number | null): void => {
    setRetryAmountMajor(amountMajor);
    setUnpaidTopup(null);
    setIsOpen(true);
  };
  const hideUnpaid = (intentId: string): void => {
    muteStoredTopupOf(intentId);
    setUnpaidTopup(null);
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
      {/* Mounted before the card, so that its arrival is announced. */}
      <div aria-live="polite" className={unpaidTopup ? undefined : "sr-only"}>
        {unpaidTopup && (
          <TopUpUnpaidNotice
            amountMajor={unpaidTopup.amountMajor}
            onHide={() => hideUnpaid(unpaidTopup.intentId)}
            onRetry={() => openDialog(unpaidTopup.amountMajor)}
          />
        )}
      </div>
      <button
        // Without it the icon's title is read as part of a custom label.
        aria-label={label}
        className={className}
        onClick={() => openDialog(null)}
        ref={buttonRef}
        type="button"
      >
        <PlusIcon />
        {label}
      </button>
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
