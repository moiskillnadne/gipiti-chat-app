"use client";

import { UserX } from "lucide-react";
import { type MouseEvent, useRef, useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { SettingsGroup } from "../../_components/settings-group";
import { SettingsRow } from "../../_components/settings-row";
import { DeleteAccountDialog } from "./delete-account-dialog";
import { useDeleteAccount } from "./use-delete-account";

/** The last row of the page, quiet on purpose. */
export function DeleteAccountRow({
  email,
  minorUnits,
}: {
  email: string;
  /** Of the balance's currency. */
  minorUnits: number;
}) {
  const t = useTranslations("account.security.deletion");
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const state = useDeleteAccount();

  const open = (event: MouseEvent<HTMLButtonElement>): void => {
    // Safari does not focus a clicked button.
    openerRef.current = event.currentTarget;
    setIsOpen(true);
    state.reload();
  };

  return (
    <>
      <SettingsGroup>
        <SettingsRow
          action={{ onClick: open }}
          icon={<UserX />}
          label={t("row")}
        />
      </SettingsGroup>
      {isOpen && (
        <DeleteAccountDialog
          email={email}
          minorUnits={minorUnits}
          onClose={() => setIsOpen(false)}
          returnFocusRef={openerRef}
          state={state}
        />
      )}
    </>
  );
}
