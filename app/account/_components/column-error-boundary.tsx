"use client";

import { catchError, type ErrorInfo } from "next/error";
import { type ReactNode, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { getClientDiagnostics, truncateStack } from "@/lib/client-diagnostics";
import { clientLog } from "@/lib/client-logger";
import { useTranslations } from "@/lib/i18n/translate";

function ColumnError({ error, retry }: ErrorInfo) {
  const t = useTranslations("account");

  useEffect(() => {
    const failure = error instanceof Error ? error : null;
    clientLog.error("Account column failed to load", {
      message: failure?.message,
      stack: truncateStack(failure?.stack),
      ...getClientDiagnostics(),
    });
  }, [error]);

  return (
    <div
      className="flex flex-col gap-3 rounded-[16px] border border-rule bg-card p-4"
      role="alert"
    >
      <p className="text-[15px]">{t("columnError.title")}</p>
      <Button onClick={retry} size="lg">
        {t("columnError.retry")}
      </Button>
    </div>
  );
}

/**
 * Keeps a column that could not load from taking the open section down with
 * it; the shell around it keeps its link back to the chat. `catchError` lets
 * `redirect()` and `notFound()` through.
 */
export const ColumnErrorBoundary = catchError(
  (_props: { children?: ReactNode }, errorInfo: ErrorInfo) => (
    <ColumnError {...errorInfo} />
  )
);
