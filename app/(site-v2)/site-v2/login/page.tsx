import type { ReactElement } from "react";

import { LoginForm } from "@/app/(auth)/_components/login-form";
import { AuthShell } from "@/components/site-v2/auth/auth-shell";
import { getTranslations } from "@/lib/i18n/translate";
import { authMediaLogin } from "@/lib/marketing/site-v2-auth-content";
import { isSignupEnabled } from "@/server/flags";

export default async function Page(): Promise<ReactElement> {
  const showSignup = await isSignupEnabled();
  const t = await getTranslations("auth.login");

  return (
    <AuthShell lead={t("subtitle")} media={authMediaLogin} title={t("title")}>
      <LoginForm showSignup={showSignup} />
    </AuthShell>
  );
}
