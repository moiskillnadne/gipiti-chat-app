"use client";

import { AuthPageHeader } from "@/components/auth-page-header";
import { AuthPageLayout } from "@/components/auth-page-layout";
import { useTranslations } from "@/lib/i18n/translate";
import { LoginForm } from "../_components/login-form";

type LoginPageClientProps = {
  showSignup: boolean;
};

export function LoginPageClient({ showSignup }: LoginPageClientProps) {
  const t = useTranslations("auth.login");

  return (
    <AuthPageLayout>
      <AuthPageHeader subtitle={t("subtitle")} title={t("title")} />
      <LoginForm showSignup={showSignup} />
    </AuthPageLayout>
  );
}
