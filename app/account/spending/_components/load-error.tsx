"use client";

import { useState } from "react";
import { getApiErrorMessageKey } from "@/client/shared/api/errors";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";

/** A read that failed, with what went wrong and a way to try again. */
export function LoadError({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: unknown;
  onRetry: () => Promise<unknown>;
}) {
  const t = useTranslations("account.spending");
  const tErrors = useTranslations("errors");
  const [isRetrying, setIsRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const retry = async (): Promise<void> => {
    if (isRetrying) {
      return;
    }
    setIsRetrying(true);
    try {
      await onRetry();
    } finally {
      setIsRetrying(false);
      setAttempt((count) => count + 1);
    }
  };

  return (
    <div
      className="flex flex-col gap-3 rounded-[16px] border border-rule bg-card p-4"
      role="alert"
    >
      {/* A new node after each try, so that the same failure is read again. */}
      <div className="flex flex-col gap-3" key={attempt}>
        <p className="text-[15px]">{title}</p>
        <p className="text-ink-2 text-sm">
          {tErrors(getApiErrorMessageKey(error) ?? "api.unknown")}
        </p>
      </div>
      {/* `aria-disabled`: the button keeps the focus while it works. */}
      <Button
        aria-busy={isRetrying}
        aria-disabled={isRetrying}
        className="min-h-11 aria-disabled:opacity-60"
        onClick={retry}
        size="lg"
      >
        <span>{isRetrying ? t("loading") : t("retry")}</span>
      </Button>
    </div>
  );
}
