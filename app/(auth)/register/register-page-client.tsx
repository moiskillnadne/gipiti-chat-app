"use client";

import { AuthPageHeader } from "@/components/auth-page-header";
import { AuthPageLayout } from "@/components/auth-page-layout";
import { useTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import { RegisterOptions } from "../_components/external/register-options";
import { RegisterForm } from "../_components/register-form";

export function RegisterPageClient({
  providers,
  returnTo,
}: {
  providers: ExternalProviderId[];
  returnTo: string | null;
}) {
  const t = useTranslations("auth.register");

  return (
    <AuthPageLayout>
      <AuthPageHeader subtitle={t("subtitle")} title={t("title")} />
      {providers.length > 0 ? (
        <div className="flex flex-col gap-4">
          <RegisterOptions
            look="old"
            providers={providers}
            returnTo={returnTo}
          />
          <RegisterForm hasProviders />
        </div>
      ) : (
        <RegisterForm />
      )}
    </AuthPageLayout>
  );
}
