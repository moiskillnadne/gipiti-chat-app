import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import { getTranslations } from "@/lib/i18n/translate";
import { siteLegalContent } from "@/lib/marketing/site-v2-legal-content";

import shared from "../shared.module.css";
import { CopyButton } from "./copy-button";
import styles from "./legal.module.css";
import { LegalShell } from "./legal-shell";

export const SupportView = async (): Promise<ReactElement> => {
  const t = await getTranslations("legal.support");
  const tCommon = await getTranslations("common.buttons");
  const email = t("email");

  return (
    <LegalShell
      // Leads to the chat: the page is opened from inside the app too.
      back={
        <Link className={styles.back} href="/chat">
          <ChevronLeft aria-hidden="true" size={18} />
          {tCommon("back")}
        </Link>
      }
      lead={t("description")}
      path="/legal/support"
      title={t("title")}
    >
      <div className={styles.contact}>
        <h2 className={styles.contactTitle}>{t("contactTitle")}</h2>
        <p>{t("contactDescription")}</p>
        <a
          className={`${shared.button} ${styles.mail}`}
          href={`mailto:${email}`}
        >
          {email}
        </a>
        <CopyButton
          className={styles.copy}
          copiedLabel={siteLegalContent.copied}
          label={siteLegalContent.copy}
          value={email}
        />
      </div>
    </LegalShell>
  );
};
