"use client";

import { Check } from "lucide-react";
import { type ReactElement, useId, useState } from "react";

import { useSaveEmailSubscription } from "@/components/email-preferences/use-email-preferences";
import { clientLog } from "@/lib/client-logger";
import { CONSENT_TEXT_VERSIONS } from "@/lib/email-preferences/consent-text";
import { useTranslations } from "@/lib/i18n/translate";

type SaveStatus = "idle" | "saving" | "saved" | "saveFailed" | "disableFailed";

/** The consent to the letters, empty until the user ticks it. */
export function ConsentCheckbox(): ReactElement {
  const t = useTranslations("emailPreferences.verify");
  const save = useSaveEmailSubscription();
  const labelId = useId();
  const descriptionId = useId();
  const [isChecked, setIsChecked] = useState(false);
  const [status, setStatus] = useState<SaveStatus>("idle");

  const change = async (next: boolean): Promise<void> => {
    if (status === "saving") {
      return;
    }
    setIsChecked(next);
    setStatus("saving");
    try {
      await save({
        isSubscribed: next,
        source: "verify_page",
        textVersion: CONSENT_TEXT_VERSIONS.checkbox,
      });
      setStatus(next ? "saved" : "idle");
    } catch (error) {
      clientLog.error("[email-preferences] checkbox was not saved", {
        errorName: error instanceof Error ? error.name : "unknown",
      });
      setIsChecked(!next);
      setStatus(next ? "saveFailed" : "disableFailed");
    }
  };

  const hasFailed = status === "saveFailed" || status === "disableFailed";

  return (
    <div className="mt-5">
      <label className="relative flex min-h-11 cursor-pointer items-start gap-3 rounded-[16px] border border-rule px-4 py-3.5">
        <input
          aria-describedby={descriptionId}
          aria-labelledby={labelId}
          checked={isChecked}
          className="peer sr-only"
          onChange={(event) => change(event.target.checked)}
          type="checkbox"
        />
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-[7px] border-[1.5px] border-ink-3 transition-colors duration-150 ease-canon peer-checked:border-ink peer-checked:bg-ink peer-focus-visible:outline-2 peer-focus-visible:outline-ring peer-focus-visible:outline-offset-2"
        >
          {isChecked && (
            <Check className="size-4 text-citrus" strokeWidth={3} />
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-base text-ink leading-[1.4]" id={labelId}>
            {t("label")}
          </span>
          <span
            className="text-[13px] text-ink-3 leading-[1.45]"
            id={descriptionId}
          >
            {t("description")}
          </span>
        </span>
      </label>
      {status === "saved" && (
        <output className="mt-2 block text-sm text-success-ink">
          {t("saved")}
        </output>
      )}
      {hasFailed && (
        <p className="mt-2 text-danger-ink text-sm" role="alert">
          {t(status)}
        </p>
      )}
    </div>
  );
}
