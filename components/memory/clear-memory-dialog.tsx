"use client";

import { type RefObject, useState } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";

import { useDescribeMemoryError } from "./hooks/use-describe-memory-error";

const DANGER_CLASS = "bg-danger-ink text-white hover:bg-danger-ink/90";

type ClearMemoryDialogProps = {
  isProject: boolean;
  factCount: number;
  isNarrow: boolean;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
};

/** "Clear this memory?": a sheet on a phone, a dialog from 768px. */
export function ClearMemoryDialog({
  isProject,
  factCount,
  isNarrow,
  onConfirm,
  onClose,
  returnFocusRef,
}: ClearMemoryDialogProps) {
  const t = useTranslations("memory");
  const describeError = useDescribeMemoryError();
  const [isClearing, setIsClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = t(isProject ? "clearProjectTitle" : "clearAccountTitle");
  const text = t(isProject ? "clearProjectText" : "clearAccountText", {
    facts: t("factCount", { count: factCount }),
  });

  const confirm = async (): Promise<void> => {
    setIsClearing(true);
    setError(null);
    try {
      await onConfirm();
    } catch (failure) {
      setError(describeError(failure));
      setIsClearing(false);
    }
  };
  const errorLine = error ? (
    <p className="text-[13px] text-danger-ink" role="alert">
      {error}
    </p>
  ) : null;
  const handleOpenChange = (isOpen: boolean): void => {
    if (!(isOpen || isClearing)) {
      onClose();
    }
  };

  if (isNarrow) {
    return (
      <BottomSheet
        isLocked={isClearing}
        isOpen
        onOpenChange={handleOpenChange}
        title={title}
        triggerRef={returnFocusRef}
      >
        <div className="flex flex-col gap-3.5 px-4 pt-2.5 pb-[var(--sheet-bottom-space)]">
          <span
            aria-hidden="true"
            className="h-1 w-9 self-center rounded-full bg-rule-strong"
          />
          <h2 className="font-medium text-ink text-xl">{title}</h2>
          <p className="text-[15px] text-ink-2 leading-normal">{text}</p>
          {errorLine}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <Button
              className="h-12 rounded-[14px]!"
              disabled={isClearing}
              onClick={onClose}
              variant="outline"
            >
              {t("cancel")}
            </Button>
            <Button
              className={`h-12 rounded-[14px]! ${DANGER_CLASS}`}
              disabled={isClearing}
              onClick={confirm}
            >
              {t("clearConfirm")}
            </Button>
          </div>
        </div>
      </BottomSheet>
    );
  }

  return (
    <AlertDialog onOpenChange={handleOpenChange} open>
      <AlertDialogContent
        className="w-[calc(100vw-2rem)] max-w-[440px] rounded-[20px] bg-paper sm:rounded-[20px]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        {errorLine}
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel className="mt-0 h-11" disabled={isClearing}>
            {t("cancel")}
          </AlertDialogCancel>
          <Button
            className={`h-11 ${DANGER_CLASS}`}
            disabled={isClearing}
            onClick={confirm}
          >
            {t("clearConfirm")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
