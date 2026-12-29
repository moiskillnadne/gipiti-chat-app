"use client";

import { AuthPageHeader } from "@/components/auth-page-header";
import { AuthPageLayout } from "@/components/auth-page-layout";
import { useTranslations } from "@/lib/i18n/translate";

import { ForgotPasswordForm } from "../_components/forgot-password-form";

export default function Page() {
  const t = useTranslations("auth.forgotPassword");

  return (
    <AuthPageLayout>
      <AuthPageHeader subtitle={t("subtitle")} title={t("title")} />

      <ForgotPasswordForm />
    </AuthPageLayout>
  );
}
