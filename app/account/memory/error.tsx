"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { getClientDiagnostics, truncateStack } from "@/lib/client-diagnostics";
import { clientLog } from "@/lib/client-logger";
import { useTranslations } from "@/lib/i18n/translate";
import { SectionHeader } from "../_components/section-header";

export default function AccountMemoryError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const t = useTranslations("memory");

  useEffect(() => {
    clientLog.error("Account memory failed to load", {
      message: error.message,
      digest: error.digest,
      stack: truncateStack(error.stack),
      ...getClientDiagnostics(),
    });
  }, [error]);

  return (
    <div className="flex flex-col gap-6">
      <SectionHeader title={t("title")} />
      <div
        className="flex flex-col gap-3 rounded-[16px] border border-rule bg-card p-4"
        role="alert"
      >
        <p className="text-[15px]">{t("loadFailed")}</p>
        <Button onClick={retry} size="lg">
          {t("retry")}
        </Button>
      </div>
    </div>
  );
}
