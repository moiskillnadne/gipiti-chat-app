"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

/** A confirmation that stays open while its action runs and if it fails. */
export function ConfirmDialog({
  isOpen,
  onOpenChange,
  onCloseAutoFocus,
  onConfirm,
  title,
  description,
  actionLabel,
  errorText = null,
  isPending,
  isDanger = false,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  onConfirm: () => void;
  title: string;
  description: string;
  actionLabel: string;
  errorText?: string | null;
  isPending: boolean;
  isDanger?: boolean;
}) {
  const t = useTranslations("common.buttons");

  return (
    <AlertDialog
      onOpenChange={(nextIsOpen) => {
        if (!isPending) {
          onOpenChange(nextIsOpen);
        }
      }}
      open={isOpen}
    >
      <AlertDialogContent
        className="max-h-[86dvh] w-[calc(100vw-2rem)] overflow-y-auto rounded-[16px] sm:rounded-[16px]"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {errorText && (
          <p className="text-danger-ink text-sm" role="alert">
            {errorText}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-11" disabled={isPending}>
            {t("cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            className={cn(
              isDanger && buttonVariants({ variant: "destructive" }),
              "min-h-11"
            )}
            disabled={isPending}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
          >
            {actionLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
