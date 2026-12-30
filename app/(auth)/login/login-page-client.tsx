"use client";

import { useState } from "react";

import { AuthPageHeader } from "@/components/auth-page-header";
import { AuthPageLayout } from "@/components/auth-page-layout";
import { useTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import { LoginConsent } from "../_components/external/login-consent";
import { buildRegisterHref } from "../_components/external/register-href";
import type { SignInNoticeData } from "../_components/external/sign-in-notice-params";
import { SignInOptions } from "../_components/external/sign-in-options";
import { LoginForm } from "../_components/login-form";

type LoginPageClientProps = {
  showSignup: boolean;
  providers: ExternalProviderId[];
  notice: SignInNoticeData | null;
  returnTo: string | null;
};

export function LoginPageClient({
  showSignup,
  providers,
  notice,
  returnTo,
}: LoginPageClientProps) {
  const t = useTranslations("auth.login");
  const tExternal = useTranslations("auth.external");
  const hasProviders = providers.length > 0;
  // Kept, so that the form below is not mounted anew when the address is
  // cleaned and the page renders again.
  const [keptNotice] = useState(notice);
  const services = providers
    .map((provider) => tExternal(`services.${provider}`))
    .join(", ");

  return (
    <AuthPageLayout>
      <AuthPageHeader
        subtitle={
          hasProviders
            ? tExternal("loginSubtitle", { services })
            : t("subtitle")
        }
        title={t("title")}
      />
      {hasProviders || keptNotice ? (
        <div className="flex flex-col gap-4">
          <SignInOptions
            consent={showSignup && <LoginConsent />}
            look="old"
            notice={keptNotice}
            providers={providers}
            returnTo={returnTo}
          />
          <LoginForm
            hasProviders={hasProviders}
            registerHref={
              hasProviders ? buildRegisterHref(returnTo) : undefined
            }
            showSignup={showSignup}
          />
        </div>
      ) : (
        <LoginForm showSignup={showSignup} />
      )}
    </AuthPageLayout>
  );
}
