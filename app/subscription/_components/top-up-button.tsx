"use client";

import { useState } from "react";
import { useTranslations } from "@/lib/i18n/translate";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";
import dash from "./dashboard.module.css";
import { PlusIcon } from "./icons";
import { TopUpDialog } from "./top-up-dialog";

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
}: TopUpButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const t = useTranslations("auth.subscription.balance.topup");

  const variantClass = state === "past_due" ? dash.btnOutline : dash.btnPrimary;

  return (
    <>
      <button
        className={`${dash.btn} ${variantClass} ${
          isFullWidth ? dash.btnFull : dash.btnSm
        }`}
        onClick={() => setIsOpen(true)}
        type="button"
      >
        <PlusIcon />
        {t("button")}
      </button>
      <TopUpDialog
        hasAlternativePaymentMethods={hasAlternativePaymentMethods}
        isOpen={isOpen}
        minAmountMajor={minAmountMajor}
        minorUnits={minorUnits}
        onOpenChange={setIsOpen}
      />
    </>
  );
}
