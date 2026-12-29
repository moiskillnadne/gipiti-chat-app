"use client";

import { AuthPageHeader } from "@/components/auth-page-header";
import { AuthPageLayout } from "@/components/auth-page-layout";
import { useTranslations } from "@/lib/i18n/translate";
import { RegisterForm } from "../_components/register-form";

export function RegisterPageClient() {
  const t = useTranslations("auth.register");

  return (
    <AuthPageLayout>
      <AuthPageHeader subtitle={t("subtitle")} title={t("title")} />
      <RegisterForm />
    </AuthPageLayout>
  );
}
