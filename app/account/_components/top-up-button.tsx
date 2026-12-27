"use client";

import { useLayoutEffect, useRef, useState } from "react";
import dash from "@/components/billing/dashboard.module.css";
import { PlusIcon } from "@/components/billing/icons";
import { useTranslations } from "@/lib/i18n/translate";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";
import type { RecoveredTopup } from "./run-topup-recovery-check";
import { TopUpDialog } from "./top-up-dialog";
import { useTopupRecovery } from "./use-topup-recovery";

type TopUpButtonProps = {
  state: BalanceViewState;
  /** Lower bound in MAJOR units; lowered for testers (matches the server). */
  minAmountMajor: number;
  /** The exponent of the balance's currency. */
  minorUnits: number;
  /** Fills the width of its container (the free card's stacked buttons). */
  isFullWidth?: boolean;
  /** The top-up widget also offers SBP, T-Pay and SberPay. */
  hasAlternativePaymentMethods: boolean;
  /** Replaces the dashboard's button classes (the account area's own look). */
  className?: string;
  /** Replaces the default button text. */
  label?: string;
};

/**
 * Entry point for one-time top-ups, shown in the plan card and in the free
 * card; a top-up needs no subscription. Outline style in past_due so it
 * doesn't compete with "update card".
 */
export function TopUpButton({
  state,
  minAmountMajor,
  minorUnits,
  isFullWidth = false,
  hasAlternativePaymentMethods,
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
  const t = useTranslations("auth.subscription.balance.topup");

  const variantClass = state === "past_due" ? dash.btnOutline : dash.btnPrimary;
  const dashboardClassName = `${dash.btn} ${variantClass} ${
    isFullWidth ? dash.btnFull : dash.btnSm
  }`;

  return (
    <>
      <button
        // Without it the icon's title is read as part of a custom label.
        aria-label={label}
        className={className ?? dashboardClassName}
        onClick={() => setIsOpen(true)}
        type="button"
      >
        <PlusIcon />
        {label ?? t("button")}
      </button>
      <TopUpDialog
        hasAlternativePaymentMethods={hasAlternativePaymentMethods}
        isOpen={isOpen}
        minAmountMajor={minAmountMajor}
        minorUnits={minorUnits}
        onOpenChange={handleOpenChange}
        recoveredTopup={recoveredTopup}
      />
    </>
  );
}
