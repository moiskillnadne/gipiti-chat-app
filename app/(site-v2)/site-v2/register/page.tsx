import { redirect } from "next/navigation";
import type { ReactElement } from "react";

import { loadSignInProviders } from "@/app/(auth)/_components/external/load-sign-in-providers";
import { RegisterOptions } from "@/app/(auth)/_components/external/register-options";
import { RegisterForm } from "@/app/(auth)/_components/register-form";
import { AuthShell } from "@/components/site-v2/auth/auth-shell";
import { getTranslations } from "@/lib/i18n/translate";
import { authMediaRegister } from "@/lib/marketing/site-v2-auth-content";
import { isSignupEnabled } from "@/server/flags";

export default async function Page(): Promise<ReactElement> {
  const [isEnabled, providers, t] = await Promise.all([
    isSignupEnabled(),
    loadSignInProviders(),
    getTranslations("auth.register"),
  ]);
  if (!isEnabled) {
    redirect("/login");
  }
  const hasProviders = providers.length > 0;

  return (
    <AuthShell
      intro={
        hasProviders && <RegisterOptions look="new" providers={providers} />
      }
      lead={hasProviders ? undefined : t("subtitle")}
      media={authMediaRegister}
      title={t("title")}
    >
      <RegisterForm hasProviders={hasProviders} />
    </AuthShell>
  );
}
