"use client";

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
  onRetry: () => void;
}) {
  const t = useTranslations("account.spending");
  const tErrors = useTranslations("errors");

  return (
    <div
      className="flex flex-col gap-3 rounded-[16px] border border-rule bg-card p-4"
      role="alert"
    >
      <p className="text-[15px]">{title}</p>
      <p className="text-ink-2 text-sm">
        {tErrors(getApiErrorMessageKey(error) ?? "api.unknown")}
      </p>
      <Button className="min-h-11" onClick={onRetry} size="lg">
        {t("retry")}
      </Button>
    </div>
  );
}
