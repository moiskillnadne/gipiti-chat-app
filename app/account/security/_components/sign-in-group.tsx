import { getTranslations } from "@/lib/i18n/translate";
import { ChangePasswordRow } from "./change-password-row";
import { EmailRow } from "./email-row";
import { LogoutEverywhereRow } from "./logout-everywhere-row";
import { SecurityGroup } from "./security-group";

export async function SignInGroup({
  email,
  isEmailVerified,
  hasApiKeys,
}: {
  email: string;
  isEmailVerified: boolean;
  hasApiKeys: boolean;
}) {
  const t = await getTranslations("account.security");

  return (
    <SecurityGroup
      note={t(hasApiKeys ? "logoutAll.noteWithKeys" : "logoutAll.note")}
      title={t("signInHeading")}
    >
      <EmailRow email={email} isVerified={isEmailVerified} />
      <ChangePasswordRow email={email} />
      <LogoutEverywhereRow hasApiKeys={hasApiKeys} />
    </SecurityGroup>
  );
}
