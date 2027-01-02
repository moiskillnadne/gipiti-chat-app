"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { PlusIcon } from "@/components/billing/icons";
import type { RecoveredTopup } from "./run-topup-recovery-check";
import { TopUpDialog } from "./top-up-dialog";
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
 * Entry point for one-time top-ups; a top-up needs no subscription.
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
      setIsOpen(true);
    },
  });
  const handleOpenChange = (open: boolean): void => {
    if (!open) {
      setRecoveredTopup(null);
    }
    setIsOpen(open);
  };

  return (
    <>
      <button
        // Without it the icon's title is read as part of a custom label.
        aria-label={label}
        className={className}
        onClick={() => setIsOpen(true)}
        type="button"
      >
        <PlusIcon />
        {label}
      </button>
      <TopUpDialog
        hasAlternativePaymentMethods={hasAlternativePaymentMethods}
        hasFirstPaymentBonus={hasFirstPaymentBonus}
        isOpen={isOpen}
        minAmountMajor={minAmountMajor}
        minorUnits={minorUnits}
        onOpenChange={handleOpenChange}
        recoveredTopup={recoveredTopup}
      />
    </>
  );
}
