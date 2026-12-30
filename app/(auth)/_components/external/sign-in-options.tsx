"use client";

import { type ReactNode, useState } from "react";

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
  /** The page's `callbackUrl`, as the server read it. */
  returnTo?: string | null;
  /**
   * The consent under the buttons. Absent when this way in creates no account
   * (sign-up closed) or the page says it above the buttons.
   */
  consent?: ReactNode;
};

/**
 * What stands above the email form: the message of a failed return and, with a
 * service on, the buttons, the consent and «или по почте».
 */
export function SignInOptions({
  look,
  providers,
  notice,
  returnTo,
  consent,
}: SignInOptionsProps) {
  const t = useTranslations("auth.external");
  // Kept: the page may render again without the address's parameters.
  const [keptNotice] = useState(notice ?? null);

  return (
    <div className={`${styles.options} ${styles[look]}`}>
      {keptNotice && <SignInNotice notice={keptNotice} />}
      {providers.length > 0 && (
        <>
          <ProviderButtons initialReturnTo={returnTo} providers={providers} />
          {consent}
          <p className={styles.divider}>
            <span>{t("orByEmail")}</span>
          </p>
        </>
      )}
    </div>
  );
}
