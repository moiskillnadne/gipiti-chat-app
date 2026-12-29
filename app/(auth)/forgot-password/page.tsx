import { getTranslations } from "@/lib/i18n/translate";

import { buildForgotSubtitle } from "../_components/external/forgot-subtitle";
import { loadSignInProviders } from "../_components/external/load-sign-in-providers";
import { ForgotPasswordPageClient } from "./forgot-password-page-client";

export default async function Page() {
  const [t, providers] = await Promise.all([
    getTranslations("auth.forgotPassword"),
    loadSignInProviders(),
  ]);

  return (
    <ForgotPasswordPageClient
      subtitle={await buildForgotSubtitle(t("subtitle"), providers)}
    />
  );
}
