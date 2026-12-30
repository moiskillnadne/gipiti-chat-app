"use client";

import { LogOut } from "lucide-react";
import { type MouseEvent, useState } from "react";

import {
  getApiErrorCode,
  getApiErrorMessageKey,
} from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { signOutToLogin } from "@/components/sign-out-to-login";
import { useTranslations } from "@/lib/i18n/translate";
import { ConfirmDialog } from "../../_components/confirm-dialog";
import { SettingsRow } from "../../_components/settings-row";
import { useReturnFocus } from "./use-return-focus";

export function LogoutEverywhereRow({
  connectedServices = [],
}: {
  /** Names of the connected sign-in services, which a logout keeps. */
  connectedServices?: string[];
}) {
  const t = useTranslations("account.security.logoutAll");
  const tMethods = useTranslations("account.security.methods");
  const tErrors = useTranslations("errors");
  const returnFocus = useReturnFocus();
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const keptText =
    connectedServices.length > 0
      ? ` ${tMethods(
          connectedServices.length > 1 ? "logoutKeepsMany" : "logoutKeeps",
          { services: connectedServices.join(tMethods("restJoin")) }
        )}`
      : "";

  const open = (event: MouseEvent<HTMLButtonElement>): void => {
    returnFocus.remember(event.currentTarget);
    setErrorText(null);
    setIsOpen(true);
  };

  const handleConfirm = async (): Promise<void> => {
    setIsPending(true);
    setErrorText(null);
    try {
      await api.auth.logoutAll();
    } catch (error) {
      // A 401 says this session is already over: sign out here as well.
      if (getApiErrorCode(error) !== "UNAUTHORIZED") {
        const errorKey = getApiErrorMessageKey(error);
        setErrorText(errorKey ? tErrors(errorKey) : null);
        setIsPending(false);
        return;
      }
    }

    // Stays pending when it works: the page is about to be left.
    if (!(await signOutToLogin())) {
      setIsPending(false);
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
        description={`${t("note")}${keptText}`}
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
