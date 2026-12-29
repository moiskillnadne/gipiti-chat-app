"use client";

import Link from "next/link";
import { AuthPageLayout } from "@/components/auth-page-layout";
import { useTranslations } from "@/lib/i18n/translate";

import { ResetPasswordForm } from "../_components/reset-password-form";

type ResetPasswordPageClientProps = {
  /** The reset token from the link, read from the URL by the server page. */
  token: string;
};

export function ResetPasswordPageClient({
  token,
}: ResetPasswordPageClientProps) {
  const t = useTranslations("auth.resetPassword");

  // Show error if no token in URL
  if (!token) {
    return (
      <AuthPageLayout>
        <div className="flex flex-col items-center justify-center gap-6 px-4 text-center sm:px-16">
          <h3 className="font-semibold text-2xl">{t("invalidToken")}</h3>
          <p className="text-gray-500 text-sm">{t("invalidTokenMessage")}</p>
          <Link
            className="font-semibold text-gray-800 hover:underline"
            href="/forgot-password"
          >
            {t("requestNewLink")}
          </Link>
        </div>
      </AuthPageLayout>
    );
  }

  return (
    <AuthPageLayout>
      <div className="flex flex-col items-center justify-center gap-2 px-4 text-center sm:px-16">
        <h3 className="font-semibold text-2xl">{t("title")}</h3>
        <p className="text-gray-500 text-sm">{t("subtitle")}</p>
      </div>

      <ResetPasswordForm token={token} />
    </AuthPageLayout>
  );
}
