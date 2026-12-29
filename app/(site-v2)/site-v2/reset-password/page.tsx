import Link from "next/link";
import type { ReactElement } from "react";

import { ResetPasswordForm } from "@/app/(auth)/_components/reset-password-form";
import styles from "@/components/site-v2/auth/auth.module.css";
import { AuthShell } from "@/components/site-v2/auth/auth-shell";
import shared from "@/components/site-v2/shared.module.css";
import { getTranslations } from "@/lib/i18n/translate";
import { authMediaPassword } from "@/lib/marketing/site-v2-auth-content";

type PageProps = {
  searchParams: Promise<{ token?: string | string[] }>;
};

export default async function Page({
  searchParams,
}: PageProps): Promise<ReactElement> {
  const { token } = await searchParams;
  const t = await getTranslations("auth.resetPassword");

  if (typeof token !== "string" || !token) {
    return (
      <AuthShell
        lead={t("invalidTokenMessage")}
        media={authMediaPassword}
        title={t("invalidToken")}
      >
        <Link
          className={`${shared.button} ${shared.accent} ${styles.action}`}
          href="/forgot-password"
          prefetch={false}
        >
          {t("requestNewLink")}
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      lead={t("subtitle")}
      media={authMediaPassword}
      title={t("title")}
    >
      <ResetPasswordForm token={token} />
    </AuthShell>
  );
}
