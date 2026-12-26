"use client";

import { Check, Mail } from "lucide-react";

import { useResendVerification } from "@/app/subscription/_components/use-resend-verification";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { SettingsRow } from "../../_components/settings-row";

/** The longest address that fits beside the label on a narrow phone. */
const MAX_INLINE_ADDRESS_LENGTH = 20;
/** A long address wraps anywhere rather than being cut. */
const ADDRESS_CLASS = "min-w-0 [overflow-wrap:anywhere]";

function UnverifiedEmailRow({ email }: { email: string }) {
  const t = useTranslations("account.security.email");
  const { formAction, isPending } = useResendVerification();

  return (
    <SettingsRow
      action={{
        formAction,
        hiddenFields: { email },
        isDisabled: isPending,
      }}
      description={
        <>
          <span className={`block ${ADDRESS_CLASS}`}>{email}</span>
          <span className="block text-danger-ink">{t("unverified")}</span>
        </>
      }
      icon={<Mail />}
      label={t("label")}
    />
  );
}

export function EmailRow({
  email,
  isVerified,
}: {
  email: string;
  isVerified: boolean;
}) {
  const t = useTranslations("account.security.email");

  if (!isVerified) {
    return <UnverifiedEmailRow email={email} />;
  }

  // A long address goes under the label on a phone, where it has the width.
  const isLong = email.length > MAX_INLINE_ADDRESS_LENGTH;

  return (
    <SettingsRow
      description={
        isLong ? (
          <span className={`block lg:hidden ${ADDRESS_CLASS}`}>{email}</span>
        ) : undefined
      }
      icon={<Mail />}
      label={t("label")}
      value={
        <span className="flex items-center justify-end gap-1.5">
          <span className={cn(ADDRESS_CLASS, isLong && "max-lg:hidden")}>
            {email}
          </span>
          <Check aria-hidden className="size-4 shrink-0 text-success-ink" />
          <span className="sr-only">{t("verified")}</span>
        </span>
      }
    />
  );
}
