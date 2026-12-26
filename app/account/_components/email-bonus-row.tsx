"use client";

import { Mail } from "lucide-react";
import { useResendVerification } from "@/app/subscription/_components/use-resend-verification";
import { useTranslations } from "@/lib/i18n/translate";
import { SettingsRow } from "./settings-row";

export function EmailBonusRow({
  email,
  amountText,
}: {
  email: string;
  amountText: string | null;
}) {
  const t = useTranslations("account.bonus");
  const { formAction, isPending } = useResendVerification();

  return (
    <SettingsRow
      action={{
        formAction,
        hiddenFields: { email },
        isDisabled: isPending,
      }}
      icon={<Mail />}
      label={t("email")}
      value={amountText}
      valueTone="success"
    />
  );
}
