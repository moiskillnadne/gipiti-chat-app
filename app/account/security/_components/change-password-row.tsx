"use client";

import { LockKeyhole } from "lucide-react";
import { type MouseEvent, useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { SettingsRow } from "../../_components/settings-row";
import { ChangePasswordDialog } from "./change-password-dialog";
import { useReturnFocus } from "./use-return-focus";

export function ChangePasswordRow({
  email,
  onOpenChange,
}: {
  email: string;
  /** For a parent that must keep the row while its dialog is open. */
  onOpenChange?: (isOpen: boolean) => void;
}) {
  const t = useTranslations("account.security.password");
  const returnFocus = useReturnFocus();
  const [isOpen, setIsOpen] = useState(false);

  const changeOpen = (nextIsOpen: boolean): void => {
    setIsOpen(nextIsOpen);
    onOpenChange?.(nextIsOpen);
  };

  const open = (event: MouseEvent<HTMLButtonElement>): void => {
    returnFocus.remember(event.currentTarget);
    changeOpen(true);
  };

  return (
    <>
      <SettingsRow
        action={{ onClick: open }}
        icon={<LockKeyhole />}
        label={t("row")}
      />
      <ChangePasswordDialog
        email={email}
        isOpen={isOpen}
        onCloseAutoFocus={returnFocus.restore}
        onOpenChange={changeOpen}
      />
    </>
  );
}
