"use client";

import { useTranslations } from "@/lib/i18n/translate";
import { NamedGroup } from "../../_components/named-group";
import { ChangePasswordRow } from "./change-password-row";
import { EmailRow } from "./email-row";
import { LogoutEverywhereRow } from "./logout-everywhere-row";

/** The screen for a password alone, with no service to connect. */
export function SignInGroup({
  email,
  isEmailVerified,
}: {
  email: string;
  isEmailVerified: boolean;
}) {
  const t = useTranslations("account.security");

  return (
    <NamedGroup note={t("logoutAll.note")} title={t("signInHeading")}>
      <EmailRow email={email} isVerified={isEmailVerified} />
      <ChangePasswordRow email={email} />
      <LogoutEverywhereRow />
    </NamedGroup>
  );
}
