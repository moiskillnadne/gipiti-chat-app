import { redirect } from "next/navigation";
import type { ReactElement } from "react";

import { loadSignInProviders } from "@/app/(auth)/_components/external/load-sign-in-providers";
import { readReturnTo } from "@/app/(auth)/_components/external/read-return-to";
import { RegisterOptions } from "@/app/(auth)/_components/external/register-options";
import { RegisterForm } from "@/app/(auth)/_components/register-form";
import { AuthShell } from "@/components/site-v2/auth/auth-shell";
import { getTranslations } from "@/lib/i18n/translate";
import { authMediaRegister } from "@/lib/marketing/site-v2-auth-content";
import { isSignupEnabled } from "@/server/flags";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const signup = isSignupEnabled();
  const [isEnabled, { providers }, query, t] = await Promise.all([
    signup,
    loadSignInProviders(signup),
    searchParams,
    getTranslations("auth.register"),
  ]);
  if (!isEnabled) {
    redirect("/login");
  }
  const hasProviders = providers.length > 0;

  return (
    <AuthShell
      intro={
        hasProviders && (
          <RegisterOptions
            look="new"
            providers={providers}
            returnTo={readReturnTo(query.callbackUrl)}
          />
        )
      }
      lead={hasProviders ? undefined : t("subtitle")}
      media={authMediaRegister}
      title={t("title")}
    >
      <RegisterForm hasProviders={hasProviders} />
    </AuthShell>
  );
}
