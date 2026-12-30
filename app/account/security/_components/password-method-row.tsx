"use client";

import { LockKeyhole } from "lucide-react";
import { useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { buildActionClass } from "../../_components/access-links";
import { ChangePasswordDialog } from "./change-password-dialog";
import { buildControlRef, CONTROL_ATTRIBUTE } from "./control-ref";
import { MethodRow } from "./method-row";

export function PasswordMethodRow({
  email,
  hasPassword,
  onSetPassword,
}: {
  email: string;
  hasPassword: boolean;
  /** For an account without a password, which has nothing to change. */
  onSetPassword: () => void;
}) {
  const t = useTranslations("account.security.methods");
  const [isChanging, setIsChanging] = useState(false);
  const action = hasPassword ? t("change") : t("set");

  return (
    <MethodRow
      description={hasPassword ? t("passwordSet") : t("passwordNotSet")}
      icon={<LockKeyhole className="size-5" />}
      label={t("password")}
    >
      <button
        aria-label={`${action}: ${t("password")}`}
        className={`${buildActionClass(false)} shrink-0`}
        onClick={hasPassword ? () => setIsChanging(true) : onSetPassword}
        type="button"
        {...{ [CONTROL_ATTRIBUTE]: "password" }}
      >
        {action}
      </button>
      {hasPassword && (
        <ChangePasswordDialog
          email={email}
          isOpen={isChanging}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            buildControlRef("password").current?.focus();
          }}
          onOpenChange={setIsChanging}
        />
      )}
    </MethodRow>
  );
}
