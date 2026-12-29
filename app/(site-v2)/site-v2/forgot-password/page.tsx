import type { ReactElement } from "react";

import { ForgotPasswordForm } from "@/app/(auth)/_components/forgot-password-form";
import { AuthShell } from "@/components/site-v2/auth/auth-shell";
import { getTranslations } from "@/lib/i18n/translate";
import { authMediaPassword } from "@/lib/marketing/site-v2-auth-content";

export default async function Page(): Promise<ReactElement> {
  const t = await getTranslations("auth.forgotPassword");

  return (
    <AuthShell
      lead={t("subtitle")}
      media={authMediaPassword}
      title={t("title")}
    >
      <ForgotPasswordForm />
    </AuthShell>
  );
}
