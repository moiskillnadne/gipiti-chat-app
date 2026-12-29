import type { ReactNode } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import styles from "./external.module.css";
import { ProviderButtons } from "./provider-buttons";
import { SignInNotice } from "./sign-in-notice";
import type { SignInNoticeData } from "./sign-in-notice-params";

export type AuthLook = "old" | "new";

type SignInOptionsProps = {
  look: AuthLook;
  providers: readonly ExternalProviderId[];
  notice?: SignInNoticeData | null;
  /**
   * The consent under the buttons. Absent when this way in creates no account
   * (sign-up closed) or the page says it above the buttons.
   */
  consent?: ReactNode;
};

/**
 * What stands above the email form when a service is on: the message of a
 * failed return, the buttons, the consent and «или по почте».
 */
export function SignInOptions({
  look,
  providers,
  notice,
  consent,
}: SignInOptionsProps) {
  const t = useTranslations("auth.external");

  return (
    <div className={`${styles.options} ${styles[look]}`}>
      {notice && <SignInNotice notice={notice} />}
      <ProviderButtons providers={providers} />
      {consent}
      <p className={styles.divider}>
        <span>{t("orByEmail")}</span>
      </p>
    </div>
  );
}
