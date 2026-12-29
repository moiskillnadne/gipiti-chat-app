import { useTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import { RegisterConsent } from "../register-consent";
import styles from "./external.module.css";
import { type AuthLook, SignInOptions } from "./sign-in-options";

/**
 * On `/register` the consent is about every way in: in the new pages it stands
 * under the heading, in the old ones under the buttons.
 */
export function RegisterOptions({
  look,
  providers,
  returnTo,
}: {
  look: AuthLook;
  providers: readonly ExternalProviderId[];
  returnTo?: string | null;
}) {
  const t = useTranslations("auth.external");
  const consent = (
    <RegisterConsent
      className={look === "new" ? styles.leadConsent : styles.consent}
      intro={t("consent.register")}
    />
  );

  return look === "new" ? (
    <>
      {consent}
      <SignInOptions look={look} providers={providers} returnTo={returnTo} />
    </>
  ) : (
    <SignInOptions
      consent={consent}
      look={look}
      providers={providers}
      returnTo={returnTo}
    />
  );
}
