"use client";

import { AnimatePresence } from "framer-motion";
import { ChevronLeft, X } from "lucide-react";
import type { ReactNode } from "react";
import { useIsNarrow } from "@/components/projects/hooks/use-is-narrow";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { SheetHeader } from "@/components/ui/bottom-sheet/sheet-header";
import { ViewFrame } from "@/components/ui/bottom-sheet/view-frame";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useTranslations } from "@/lib/i18n/translate";

type PaywallShellProps = {
  isOpen: boolean;
  title: string;
  /** Changes with the screen: the new one slides in. */
  screen: string;
  /** Set on the second level: a back arrow takes the place of the cross. */
  onBack: (() => void) | null;
  /** The arrow is there and does nothing: a payment is being created. */
  isBackDisabled?: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Pinned under the content, never scrolled away. */
  footer: ReactNode;
};

/** A phone has no trigger to return to, and no keyboard should open. */
const NO_TRIGGER = { current: null };

/** The keyboard goes back to the composer only where there is a real one. */
const focusComposer = (): void => {
  if (window.matchMedia("(pointer: fine)").matches) {
    document
      .querySelector<HTMLElement>('[data-testid="multimodal-input"]')
      ?.focus();
  }
};

const HEADER_BUTTON =
  "flex size-11 shrink-0 items-center justify-center rounded-[12px] text-ink hover:bg-paper-2";

/** A bottom sheet below 768 px, a 480 px dialog from there. */
export function PaywallShell({
  isOpen,
  title,
  screen,
  onBack,
  isBackDisabled = false,
  onClose,
  children,
  footer,
}: PaywallShellProps) {
  const t = useTranslations("paywall");
  const isNarrow = useIsNarrow();
  const handleOpenChange = (isNextOpen: boolean): void => {
    if (!isNextOpen) {
      onClose();
    }
  };

  if (isNarrow === undefined) {
    return null;
  }

  const content = (
    <AnimatePresence custom={onBack ? 1 : -1} initial={false} mode="wait">
      <ViewFrame direction={onBack ? 1 : -1} key={screen} view={screen}>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-3 md:px-6">
          {children}
        </div>
        <div className="flex flex-none flex-col gap-2 px-4 pt-1 pb-[var(--sheet-bottom-space,24px)] md:px-6">
          {footer}
        </div>
      </ViewFrame>
    </AnimatePresence>
  );

  if (isNarrow) {
    return (
      <BottomSheet
        isOpen={isOpen}
        onOpenChange={handleOpenChange}
        title={title}
        triggerRef={NO_TRIGGER}
      >
        <div className="flex max-h-[var(--sheet-max-height)] flex-col">
          <SheetHeader
            buttonLabel={onBack ? t("back") : t("close")}
            isDeeper={onBack !== null}
            onButtonClick={
              onBack
                ? () => {
                    if (!isBackDisabled) {
                      onBack();
                    }
                  }
                : onClose
            }
            title={title}
          />
          {content}
        </div>
      </BottomSheet>
    );
  }

  return (
    <Dialog onOpenChange={handleOpenChange} open={isOpen}>
      <DialogContent
        aria-describedby={undefined}
        className="w-[min(480px,calc(100vw-2rem))] rounded-[20px] bg-paper-2"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          focusComposer();
        }}
      >
        <div className="flex items-center gap-1 px-4 pt-4 pb-2 md:pr-4 md:pl-6">
          {onBack && (
            <button
              aria-label={t("back")}
              className={`${HEADER_BUTTON} -ml-3 disabled:opacity-40`}
              disabled={isBackDisabled}
              onClick={onBack}
              type="button"
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
          )}
          <DialogTitle className="min-w-0 flex-1 font-medium text-ink text-xl">
            {title}
          </DialogTitle>
          <button
            aria-label={t("close")}
            className={HEADER_BUTTON}
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        {content}
      </DialogContent>
    </Dialog>
  );
}
