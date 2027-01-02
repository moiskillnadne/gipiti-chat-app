"use client";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { buildActionClass } from "../../_components/access-links";
import type { RetentionStage } from "./use-retention-flow";

const buttonClass = (isPrimary: boolean): string =>
  cn(
    buildActionClass(isPrimary),
    "h-12 flex-1 cursor-pointer text-[15px] aria-disabled:cursor-default aria-disabled:opacity-60"
  );

/** The buttons under an answer about the discount. */
export function RetentionFooter({
  stage,
  onClose,
  onRetry,
}: {
  stage: RetentionStage;
  onClose: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations("account.subscription.discount");

  if (stage.name === "accepted" || stage.name === "refused") {
    return (
      <button className={buttonClass(true)} onClick={onClose} type="button">
        {t("done")}
      </button>
    );
  }
  if (stage.name !== "no_answer") {
    return null;
  }

  return (
    <>
      <button
        aria-disabled={stage.isRetrying}
        className={buttonClass(false)}
        onClick={onClose}
        type="button"
      >
        {t("done")}
      </button>
      <button
        aria-disabled={stage.isRetrying}
        className={buttonClass(true)}
        onClick={onRetry}
        type="button"
      >
        {stage.isRetrying ? t("taking") : t("retry")}
      </button>
    </>
  );
}
