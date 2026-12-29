import { redirect } from "next/navigation";
import type { ReactElement } from "react";

import { RegisterForm } from "@/app/(auth)/_components/register-form";
import { AuthShell } from "@/components/site-v2/auth/auth-shell";
import { getTranslations } from "@/lib/i18n/translate";
import { authMediaRegister } from "@/lib/marketing/site-v2-auth-content";
import { isSignupEnabled } from "@/server/flags";

export default async function Page(): Promise<ReactElement> {
  if (!(await isSignupEnabled())) {
    redirect("/login");
  }
  const t = await getTranslations("auth.register");

  return (
    <AuthShell
      lead={t("subtitle")}
      media={authMediaRegister}
      title={t("title")}
    >
      <RegisterForm />
    </AuthShell>
  );
}
