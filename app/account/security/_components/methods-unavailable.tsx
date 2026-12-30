"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { useTranslations } from "@/lib/i18n/translate";
import { buildActionClass } from "../../_components/access-links";

/** In place of the methods while they are read, and after a failed read. */
export function MethodsUnavailable({
  hasFailed,
  onRetry,
}: {
  hasFailed: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations("account.security.methods");

  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-4 text-ink-3 text-sm">{t("heading")}</h2>
      {hasFailed ? (
        <div
          className="flex flex-col items-start gap-3 rounded-[16px] border border-rule bg-card p-4"
          role="alert"
        >
          <p className="text-[15px]">{t("loadFailed")}</p>
          <button
            className={buildActionClass(false)}
            onClick={onRetry}
            type="button"
          >
            {t("retry")}
          </button>
        </div>
      ) : (
        <Skeleton className="h-[72px] rounded-[16px] bg-paper-3" />
      )}
    </section>
  );
}
