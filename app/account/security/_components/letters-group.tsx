"use client";

import { MailCheck } from "lucide-react";
import { type ReactElement, useState } from "react";

import type { EmailPreferencesDto } from "@/client/shared/api/types";
import {
  useEmailPreferences,
  useSaveEmailSubscription,
} from "@/components/email-preferences/use-email-preferences";
import { MemorySwitchRow } from "@/components/memory/memory-switch-row";
import { clientLog } from "@/lib/client-logger";
import { CONSENT_TEXT_VERSIONS } from "@/lib/email-preferences/consent-text";
import { useTranslations } from "@/lib/i18n/translate";
import { NamedGroup } from "../../_components/named-group";

type Failure = "enableFailed" | "disableFailed";

/** «Письма»: the one switch of the consent to GIPITI's letters. */
export function LettersGroup({
  initial,
}: {
  /** The server's read; null when it failed. */
  initial: EmailPreferencesDto | null;
}): ReactElement | null {
  const t = useTranslations("emailPreferences.account");
  const save = useSaveEmailSubscription();
  const { data } = useEmailPreferences(true, {
    fallbackData: initial ?? undefined,
  });
  /** The position asked for while it is being saved. */
  const [pending, setPending] = useState<boolean | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  if (!data?.isAvailable) {
    return null;
  }

  const isOn = pending ?? data.isSubscribed;

  const change = async (next: boolean): Promise<void> => {
    setPending(next);
    setFailure(null);
    try {
      await save({
        isSubscribed: next,
        source: "account",
        textVersion: CONSENT_TEXT_VERSIONS.account,
      });
    } catch (error) {
      clientLog.error("[email-preferences] switch was not saved", {
        errorName: error instanceof Error ? error.name : "unknown",
      });
      setFailure(next ? "enableFailed" : "disableFailed");
    }
    setPending(null);
  };

  // An unconfirmed address reads the short note, as a switched-on one does.
  const note = isOn || !data.isEmailVerified ? t("note") : t("noteOff");

  return (
    <div className="flex flex-col gap-2">
      <NamedGroup note={failure ? undefined : note} title={t("group")}>
        <MemorySwitchRow
          hint={
            data.isEmailVerified ? t("description") : t("descriptionUnverified")
          }
          icon={<MailCheck className="text-ink-2" />}
          isDisabled={!data.isEmailVerified}
          isOn={isOn}
          isPending={pending !== null}
          label={t("row")}
          onChange={change}
        />
      </NamedGroup>
      {failure && (
        <p
          className="px-4 text-[13px] text-danger-ink leading-[1.45]"
          role="alert"
        >
          {t(failure)}
        </p>
      )}
    </div>
  );
}
