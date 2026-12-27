import { getTranslations } from "@/lib/i18n/translate";
import { NamedGroup } from "../../_components/named-group";
import { ChangePasswordRow } from "./change-password-row";
import { EmailRow } from "./email-row";
import { LogoutEverywhereRow } from "./logout-everywhere-row";

export async function SignInGroup({
  email,
  isEmailVerified,
}: {
  email: string;
  isEmailVerified: boolean;
}) {
  const t = await getTranslations("account.security");

  return (
    <NamedGroup note={t("logoutAll.note")} title={t("signInHeading")}>
      <EmailRow email={email} isVerified={isEmailVerified} />
      <ChangePasswordRow email={email} />
      <LogoutEverywhereRow />
    </NamedGroup>
  );
}
