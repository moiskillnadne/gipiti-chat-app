"use client";

import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";
import { useState } from "react";

import { getApiErrorMessageKey } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { useTranslations } from "@/lib/i18n/translate";
import { SettingsRow } from "../../_components/settings-row";
import { ConfirmDialog } from "./confirm-dialog";
import { useReturnFocus } from "./use-return-focus";

export function LogoutEverywhereRow({ hasApiKeys }: { hasApiKeys: boolean }) {
  const t = useTranslations("account.security.logoutAll");
  const tErrors = useTranslations("errors");
  const returnFocus = useReturnFocus();
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const open = (): void => {
    returnFocus.remember();
    setErrorText(null);
    setIsOpen(true);
  };

  const handleConfirm = async (): Promise<void> => {
    setIsPending(true);
    setErrorText(null);
    try {
      await api.auth.logoutAll();
    } catch (error) {
      const errorKey = getApiErrorMessageKey(error);
      setErrorText(errorKey ? tErrors(errorKey) : null);
      setIsPending(false);
      return;
    }

    // Stays pending: the page is about to be left.
    try {
      await signOut({ redirectTo: "/login" });
    } catch (error) {
      // Every session is over by now; `proxy.ts` drops the dead cookie there.
      console.error("[account] Could not sign out after logout-all", error);
      window.location.assign("/login");
    }
  };

  return (
    <>
      <SettingsRow
        action={{ onClick: open }}
        icon={<LogOut />}
        label={t("label")}
      />
      <ConfirmDialog
        actionLabel={t("action")}
        description={t(hasApiKeys ? "noteWithKeys" : "note")}
        errorText={errorText}
        isDanger
        isOpen={isOpen}
        isPending={isPending}
        onCloseAutoFocus={returnFocus.restore}
        onConfirm={handleConfirm}
        onOpenChange={setIsOpen}
        title={t("title")}
      />
    </>
  );
}
