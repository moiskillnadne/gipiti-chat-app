"use client";

import { ChevronRight, Mail } from "lucide-react";
import { useSendingState } from "@/components/email-verification/use-sending-state";
import { useVerifyEmailAction } from "@/components/email-verification/use-verify-email-action";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import { useTranslations } from "@/lib/i18n/translate";

/** The free way out of an empty balance, above the price. */
export function PaywallEmailBonusRow({
  onPress,
  onLeave,
}: {
  onPress: () => void;
  /** The page with the code opens. */
  onLeave: () => void;
}) {
  const t = useTranslations("paywall.emailBonus");
  const verifyEmail = useVerifyEmailAction();
  const { isSending, send } = useSendingState(verifyEmail, onLeave);

  return (
    <button
      aria-busy={isSending}
      aria-disabled={isSending}
      className="flex min-h-14 w-full shrink-0 items-center gap-3.5 rounded-[16px] bg-card px-3.5 py-2.5 text-left"
      onClick={() => {
        if (!isSending) {
          onPress();
          send();
        }
      }}
      type="button"
    >
      <Mail aria-hidden="true" className="size-5 shrink-0 text-ink-2" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] text-ink leading-5">
          {t("title", { amount: formatEmailBonusAmount() })}
        </span>
        <span className="text-[13px] text-ink-3 leading-[18px]">
          {isSending ? t("sending") : t("hint")}
        </span>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
    </button>
  );
}
