"use client";

import { X } from "lucide-react";
import type { ReactNode, RefObject } from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { SheetHeader } from "@/components/ui/bottom-sheet/sheet-header";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import { useIsNarrow } from "../hooks/use-is-narrow";

type ResponsiveDialogProps = {
  title: string;
  onClose: () => void;
  /** Cannot be closed now: the close controls are off. */
  isLocked?: boolean;
  /**
   * The close button of a locked dialog stays focusable. `onClose` must then
   * ignore a press while locked.
   */
  isFocusKept?: boolean;
  /** Focus goes back here on close. */
  returnFocusRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
  /** The pinned actions under the scrolling content, if there are any. */
  footer?: ReactNode;
  /** A width other than 560px from 768px. */
  desktopClassName?: string;
};

/**
 * One content, two shells: a bottom sheet below 768px, a centred dialog from
 * 768px. The content scrolls inside and the footer stays at the bottom.
 */
export function ResponsiveDialog({
  title,
  onClose,
  isLocked = false,
  isFocusKept = false,
  returnFocusRef,
  initialFocusRef,
  children,
  footer,
  desktopClassName,
}: ResponsiveDialogProps) {
  const t = useTranslations("projects.redesign");
  const isNarrow = useIsNarrow();
  const handleOpenChange = (isOpen: boolean): void => {
    if (!isOpen) {
      onClose();
    }
  };

  if (isNarrow === undefined) {
    return null;
  }

  if (isNarrow) {
    return (
      <BottomSheet
        initialFocusRef={initialFocusRef}
        isLocked={isLocked}
        isOpen
        onOpenChange={handleOpenChange}
        title={title}
        triggerRef={returnFocusRef}
      >
        <div className="flex max-h-[var(--sheet-max-height)] flex-col">
          <SheetHeader
            buttonLabel={t("close")}
            isDeeper={false}
            isDisabled={isLocked}
            isFocusKept={isFocusKept}
            onButtonClick={onClose}
            title={title}
          />
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
            {children}
          </div>
          <div
            className={cn(
              "flex gap-2.5 px-4 pb-[var(--sheet-bottom-space)]",
              footer && "pt-2"
            )}
          >
            {footer}
          </div>
        </div>
      </BottomSheet>
    );
  }

  return (
    <Dialog onOpenChange={handleOpenChange} open>
      <DialogContent
        aria-describedby={undefined}
        className={cn(
          "w-[min(560px,calc(100vw-2rem))] rounded-[20px] bg-paper",
          desktopClassName
        )}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
        onOpenAutoFocus={(event) => {
          if (initialFocusRef?.current) {
            event.preventDefault();
            initialFocusRef.current.focus();
          }
        }}
      >
        <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-3">
          <DialogTitle className="font-medium text-ink text-xl">
            {title}
          </DialogTitle>
          <button
            aria-disabled={isFocusKept ? isLocked : undefined}
            aria-label={t("close")}
            className="flex size-10 items-center justify-center rounded-[12px] text-ink hover:bg-paper-2 disabled:opacity-40 aria-disabled:opacity-40"
            disabled={isLocked && !isFocusKept}
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-1">
          {children}
        </div>
        <div
          className={cn("flex justify-end gap-2.5 px-6 pb-6", footer && "pt-4")}
        >
          {footer}
        </div>
      </DialogContent>
    </Dialog>
  );
}
