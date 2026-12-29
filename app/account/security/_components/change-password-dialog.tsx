"use client";

import { X } from "lucide-react";
import { useCallback, useRef } from "react";

import { signOutToLogin } from "@/components/sign-out-to-login";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTranslations } from "@/lib/i18n/translate";
import { ChangePasswordForm } from "./change-password-form";

/** Stays mounted while closed: it remembers that an answer was lost. */
export function ChangePasswordDialog({
  email,
  isOpen,
  onOpenChange,
  onCloseAutoFocus,
}: {
  email: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations("account.security.password");
  const tCommon = useTranslations("common.buttons");
  const formState = useRef({ isPending: false, isSignInNeeded: false });
  // Here, not in the form: the form goes away with the dialog.
  const isResultUnknownRef = useRef(false);
  const handleStateChange = useCallback(
    (state: { isPending: boolean; isSignInNeeded: boolean }): void => {
      formState.current = state;
    },
    []
  );

  const handleOpenChange = (nextIsOpen: boolean): void => {
    // Closing mid-request would lose the answer.
    if (formState.current.isPending) {
      return;
    }
    // There is no session to stay with.
    if (formState.current.isSignInNeeded) {
      signOutToLogin();
      return;
    }
    onOpenChange(nextIsOpen);
  };

  return (
    <Dialog onOpenChange={handleOpenChange} open={isOpen}>
      <DialogContent
        className="w-[min(440px,calc(100vw-2rem))] rounded-[16px]"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <div className="flex items-start gap-2 pt-3 pr-2 pl-5">
          <div className="flex min-w-0 flex-1 flex-col gap-1 pt-2">
            <DialogTitle className="font-medium text-[17px]">
              {t("row")}
            </DialogTitle>
            <DialogDescription className="text-ink-3 text-sm">
              {t("hint")}
            </DialogDescription>
          </div>
          <DialogClose
            aria-label={tCommon("close")}
            className="flex size-11 shrink-0 items-center justify-center rounded-[12px] text-ink-2 hover:bg-paper-2"
          >
            <X aria-hidden className="size-5" />
          </DialogClose>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 pt-3 pb-5">
          <ChangePasswordForm
            email={email}
            isResultUnknownRef={isResultUnknownRef}
            onChanged={() => onOpenChange(false)}
            onStateChange={handleStateChange}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
