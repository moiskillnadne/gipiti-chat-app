import { useTranslations } from "@/lib/i18n/translate";

import { RegisterConsent } from "../register-consent";
import styles from "./external.module.css";

/** On `/login`: the first sign-in through a service creates an account. */
export function LoginConsent() {
  const t = useTranslations("auth.external");

  return (
    <RegisterConsent
      className={styles.consent}
      intro={t("consent.login")}
      testId="sign-in-consent"
    />
  );
}
