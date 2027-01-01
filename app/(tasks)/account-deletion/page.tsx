import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactElement } from "react";

import { PageHeading } from "@/components/site-v2/headings";
import styles from "@/components/site-v2/legal/legal.module.css";
import shared from "@/components/site-v2/shared.module.css";
import { SitePage } from "@/components/site-v2/site-page";
import { getTranslations, type TranslateFn } from "@/lib/i18n/server-translate";
import { canonicalUrl } from "@/lib/seo/site";

import {
  ACCOUNT_DELETION_SECTIONS,
  type AccountDeletionSection,
} from "./_lib/account-deletion-sections";

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations("accountDeletion");

  return {
    title: { absolute: t("pageTitle") },
    description: t("pageDescription"),
    alternates: { canonical: canonicalUrl("/account-deletion") },
  };
};

const renderSection = (
  t: TranslateFn,
  { id, list, keys }: AccountDeletionSection
): ReactElement => {
  const items = keys.map((key) => {
    const text = t(`sections.${id}.${key}`);

    return list === "paragraphs" ? (
      <p key={key}>{text}</p>
    ) : (
      <li key={key}>{text}</li>
    );
  });

  return (
    <section key={id}>
      <h2 className={styles.articleTitle}>{t(`sections.${id}.title`)}</h2>
      <div className={styles.text}>
        {list === "steps" && <ol>{items}</ol>}
        {list === "items" && <ul>{items}</ul>}
        {list === "paragraphs" && items}
      </div>
    </section>
  );
};

/**
 * Public: the app stores ask for an address that explains account deletion. One
 * version for everyone, in the look of the new public site.
 */
export default async function AccountDeletionPage(): Promise<ReactElement> {
  const t = await getTranslations("accountDeletion");
  const email = t("supportEmail");

  return (
    <SitePage>
      <div className={`${shared.wrap} ${styles.body}`}>
        <Link className={styles.back} href="/" prefetch={false}>
          <ChevronLeft aria-hidden="true" size={18} />
          {t("home")}
        </Link>
        <div className={styles.head}>
          <PageHeading lead={t("intro")} title={t("title")} />
        </div>

        <div className={styles.article}>
          {ACCOUNT_DELETION_SECTIONS.map((section) =>
            renderSection(t, section)
          )}

          <div className={styles.links}>
            <p>
              {t("supportTitle")}:{" "}
              <a className={shared.textLink} href={`mailto:${email}`}>
                {email}
              </a>
            </p>
            <Link className={shared.textLink} href="/legal/privacy">
              {t("privacyLink")}
            </Link>
            <Link className={shared.textLink} href="/legal/offer">
              {t("offerLink")}
            </Link>
          </div>
        </div>
      </div>
    </SitePage>
  );
}
