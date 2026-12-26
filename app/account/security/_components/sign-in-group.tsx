import { getTranslations } from "@/lib/i18n/translate";
import { ChangePasswordRow } from "./change-password-row";
import { EmailRow } from "./email-row";
import { LogoutEverywhereRow } from "./logout-everywhere-row";
import { SecurityGroup } from "./security-group";

export async function SignInGroup({
  email,
  isEmailVerified,
}: {
  email: string;
  isEmailVerified: boolean;
}) {
  const t = await getTranslations("account.security");

  return (
    <SecurityGroup note={t("logoutAll.note")} title={t("signInHeading")}>
      <EmailRow email={email} isVerified={isEmailVerified} />
      <ChangePasswordRow email={email} />
      <LogoutEverywhereRow />
    </SecurityGroup>
  );
}
