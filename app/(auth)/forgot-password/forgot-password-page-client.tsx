"use client";

import { AuthPageHeader } from "@/components/auth-page-header";
import { AuthPageLayout } from "@/components/auth-page-layout";
import { useTranslations } from "@/lib/i18n/translate";

import { ForgotPasswordForm } from "../_components/forgot-password-form";

export function ForgotPasswordPageClient({ subtitle }: { subtitle: string }) {
  const t = useTranslations("auth.forgotPassword");

  return (
    <AuthPageLayout>
      <AuthPageHeader subtitle={subtitle} title={t("title")} />

      <ForgotPasswordForm />
    </AuthPageLayout>
  );
}
