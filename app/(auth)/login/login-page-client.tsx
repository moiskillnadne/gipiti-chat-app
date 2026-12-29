"use client";

import { AuthPageHeader } from "@/components/auth-page-header";
import { AuthPageLayout } from "@/components/auth-page-layout";
import { useTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import { LoginConsent } from "../_components/external/login-consent";
import type { SignInNoticeData } from "../_components/external/sign-in-notice-params";
import { SignInOptions } from "../_components/external/sign-in-options";
import { LoginForm } from "../_components/login-form";

type LoginPageClientProps = {
  showSignup: boolean;
  providers: ExternalProviderId[];
  notice: SignInNoticeData | null;
};

export function LoginPageClient({
  showSignup,
  providers,
  notice,
}: LoginPageClientProps) {
  const t = useTranslations("auth.login");
  const tExternal = useTranslations("auth.external");
  const hasProviders = providers.length > 0;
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
      {hasProviders ? (
        <div className="flex flex-col gap-4">
          <SignInOptions
            consent={showSignup && <LoginConsent />}
            look="old"
            notice={notice}
            providers={providers}
          />
          <LoginForm hasProviders showSignup={showSignup} />
        </div>
      ) : (
        <LoginForm showSignup={showSignup} />
      )}
    </AuthPageLayout>
  );
}
