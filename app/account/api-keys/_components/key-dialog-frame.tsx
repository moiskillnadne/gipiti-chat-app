"use client";

import type { ReactNode } from "react";
import tu from "@/app/account/_components/top-up.module.css";
import styles from "@/components/api-docs/api-keys.module.css";
import { XIcon } from "@/components/billing/icons";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTranslations } from "@/lib/i18n/translate";

const SHEET_CLASS =
  "top-auto bottom-0 left-0 w-full max-w-none translate-x-0 translate-y-0 rounded-t-[20px] rounded-b-none data-[state=open]:slide-in-from-bottom-full data-[state=closed]:slide-out-to-bottom-full";
const NARROW_CLASS = "w-[460px] max-w-[calc(100vw-2rem)]";
const WIDE_CLASS = "w-[540px] max-w-[calc(100vw-2rem)]";

type KeyDialogFrameProps = {
  title: string;
  /** Called for the close button, Escape and a click outside. */
  onOpenChange: (isOpen: boolean) => void;
  isWide?: boolean;
  /** Keeps the dialog open while a request is running. */
  isCloseDisabled?: boolean;
  /** A round icon drawn above the head (the "done" mark of a success). */
  lead?: ReactNode;
  children: ReactNode;
};

/**
 * The shell all key dialogs share: a centred dialog on a wide screen, a bottom
 * sheet on a phone, with the same head as the top-up and cancel dialogs.
 */
export function KeyDialogFrame({
  title,
  onOpenChange,
  isWide = false,
  isCloseDisabled = false,
  lead,
  children,
}: KeyDialogFrameProps) {
  const isMobile = useIsMobile();
  const t = useTranslations("apiKeys.form");

  const contentClass = isMobile
    ? SHEET_CLASS
    : isWide
      ? WIDE_CLASS
      : NARROW_CLASS;

  const handleOpenChange = (isOpen: boolean): void => {
    if (!(isOpen || isCloseDisabled)) {
      onOpenChange(false);
    }
  };

  return (
    <Dialog onOpenChange={handleOpenChange} open>
      <DialogContent aria-describedby={undefined} className={contentClass}>
        <div className={`${tu.body} ${isMobile ? tu.bodySheet : ""}`}>
          {lead ? <div className={styles.dialogOrb}>{lead}</div> : null}
          <div className={tu.head}>
            <DialogTitle className={tu.title}>{title}</DialogTitle>
            <button
              aria-label={t("closeAria")}
              className={tu.close}
              disabled={isCloseDisabled}
              onClick={() => onOpenChange(false)}
              type="button"
            >
              <XIcon height={14} width={14} />
            </button>
          </div>
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}
