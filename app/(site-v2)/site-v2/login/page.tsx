import type { ReactElement } from "react";

import { loadSignInProviders } from "@/app/(auth)/_components/external/load-sign-in-providers";
import { LoginConsent } from "@/app/(auth)/_components/external/login-consent";
import { readReturnTo } from "@/app/(auth)/_components/external/read-return-to";
import { parseSignInNotice } from "@/app/(auth)/_components/external/sign-in-notice-params";
import { SignInOptions } from "@/app/(auth)/_components/external/sign-in-options";
import { LoginForm } from "@/app/(auth)/_components/login-form";
import { AuthShell } from "@/components/site-v2/auth/auth-shell";
import { getTranslations } from "@/lib/i18n/translate";
import { authMediaLogin } from "@/lib/marketing/site-v2-auth-content";
import { isSignupEnabled } from "@/server/flags";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const signup = isSignupEnabled();
  const [showSignup, providers, query, t] = await Promise.all([
    signup,
    loadSignInProviders(signup),
    searchParams,
    getTranslations("auth.login"),
  ]);
  const hasProviders = providers.length > 0;
  const notice = parseSignInNotice(query.signin, query.via);

  return (
    <AuthShell
      intro={
        (hasProviders || notice) && (
          <SignInOptions
            consent={showSignup && <LoginConsent />}
            look="new"
            notice={notice}
            providers={providers}
            returnTo={readReturnTo(query.callbackUrl)}
          />
        )
      }
      lead={hasProviders ? undefined : t("subtitle")}
      media={authMediaLogin}
      title={t("title")}
    >
      <LoginForm hasProviders={hasProviders} showSignup={showSignup} />
    </AuthShell>
  );
}
