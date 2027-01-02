"use client";

import { AlertCircle, CheckCircle2, Info, XCircle } from "lucide-react";
import Link from "next/link";
import type { PaymentViewStatus } from "@/app/(auth)/manage-subscription/hooks/payment-reducer";
import { Loader } from "@/components/elements/loader";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTranslations } from "@/lib/i18n/translate";
import type { PaymentStatus } from "@/lib/types";

type PaymentLoadingOverlayProps = {
  isOpen: boolean;
  status: PaymentViewStatus | null;
  error?: string | null;
  /** No payment was started: the error must not say that one failed. */
  isCreateFailed?: boolean;
  onRetry?: () => void;
} & UnconfirmedActions;

type UnconfirmedActions = {
  isChecking: boolean;
  hasRechecked: boolean;
  onRecheck: () => void;
  onClose: () => void;
};

const statusMessageKeys: Record<PaymentStatus, string> = {
  pending: "processing",
  processing: "processing",
  verifying: "verifying",
  activating: "activating",
  succeeded: "successRedirect",
  failed: "failed",
  expired: "expired",
};

/**
 * No confirmation yet: the money may be taken. Never says it was not, and has
 * no «pay again» action. The texts are the top-up's where they fit.
 */
function PaymentUnconfirmed({
  isChecking,
  hasRechecked,
  onRecheck,
  onClose,
}: UnconfirmedActions) {
  const t = useTranslations("auth.subscription.balance.topup.unconfirmed");
  const tSubscription = useTranslations("auth.subscription.unconfirmed");

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
    >
      <DialogContent className="max-w-sm items-center gap-3 overflow-y-auto p-6 text-center">
        <Info aria-hidden="true" className="mx-auto size-8 text-ink-2" />
        <DialogTitle className="font-medium text-lg">{t("title")}</DialogTitle>
        <DialogDescription>{tSubscription("body")}</DialogDescription>
        <p className="text-muted-foreground text-sm">{t("advice")}</p>
        <p className="text-muted-foreground text-sm">
          {t("supportLead")}{" "}
          <Link className="underline" href="/legal/support">
            {t("supportLink")}
          </Link>
          .
        </p>
        {hasRechecked && !isChecking && (
          <output className="text-sm">{t("stillPending")}</output>
        )}
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          {/* Not `disabled`: that would drop the focus to the body mid-check. */}
          <Button
            aria-busy={isChecking}
            aria-disabled={isChecking}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-40"
            onClick={isChecking ? undefined : onRecheck}
            variant="outline"
          >
            {isChecking ? t("checking") : t("recheck")}
          </Button>
          <Button onClick={onClose}>{t("close")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PaymentLoadingOverlay({
  isOpen,
  status,
  error,
  isCreateFailed = false,
  onRetry,
  ...unconfirmedActions
}: PaymentLoadingOverlayProps) {
  const t = useTranslations("auth.subscription");

  if (!isOpen || !status) {
    return null;
  }

  if (status === "unconfirmed") {
    return <PaymentUnconfirmed {...unconfirmedActions} />;
  }

  const messageKey = isCreateFailed
    ? "createFailed"
    : statusMessageKeys[status];
  const isLoading =
    status === "pending" ||
    status === "processing" ||
    status === "verifying" ||
    status === "activating";
  const isSuccess = status === "succeeded";
  const isError = status === "failed" || status === "expired";

  return (
    <div
      aria-labelledby="payment-status"
      aria-modal="true"
      className="fade-in fixed inset-0 z-50 flex animate-in items-center justify-center bg-black/50 backdrop-blur-sm duration-200"
      role="dialog"
    >
      <div className="zoom-in-95 mx-4 flex max-h-[calc(100dvh-2rem)] max-w-sm animate-in flex-col items-center gap-6 overflow-y-auto rounded-lg border bg-background p-8 shadow-lg duration-200">
        {/* Icon based on status */}
        {isLoading && <Loader size={26} />}
        {isSuccess && (
          <CheckCircle2 aria-hidden="true" className="size-8 text-green-500" />
        )}
        {isError && (
          <XCircle aria-hidden="true" className="size-8 text-red-500" />
        )}

        <div className="flex flex-col items-center gap-2 text-center">
          <p className="font-medium text-lg" id="payment-status">
            {t(messageKey)}
          </p>

          {/* Show wait message for loading states */}
          {isLoading && (
            <p className="max-w-xs text-muted-foreground text-sm">
              {t("pleaseWait")}
            </p>
          )}

          {/* Show error message if provided */}
          {isError && error && (
            <div className="mt-2 flex items-start gap-2 rounded-md bg-destructive/10 p-3">
              <AlertCircle
                aria-hidden="true"
                className="size-4 shrink-0 text-destructive"
              />
              <p className="text-danger-ink text-sm">{error}</p>
            </div>
          )}

          {/* Show retry button for errors */}
          {isError && onRetry && (
            <Button
              className="mt-4"
              onClick={onRetry}
              size="lg"
              variant="outline"
            >
              {t("retryPayment")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
