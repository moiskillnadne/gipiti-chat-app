import type { ReactElement } from "react";

import { buildForgotSubtitle } from "@/app/(auth)/_components/external/forgot-subtitle";
import { loadSignInProviders } from "@/app/(auth)/_components/external/load-sign-in-providers";
import { ForgotPasswordForm } from "@/app/(auth)/_components/forgot-password-form";
import { AuthShell } from "@/components/site-v2/auth/auth-shell";
import { getTranslations } from "@/lib/i18n/translate";
import { authMediaPassword } from "@/lib/marketing/site-v2-auth-content";

export default async function Page(): Promise<ReactElement> {
  const [t, providers] = await Promise.all([
    getTranslations("auth.forgotPassword"),
    loadSignInProviders(),
  ]);
  const lead = await buildForgotSubtitle(t("subtitle"), providers);

  return (
    <AuthShell lead={lead} media={authMediaPassword} title={t("title")}>
      <ForgotPasswordForm />
    </AuthShell>
  );
}
