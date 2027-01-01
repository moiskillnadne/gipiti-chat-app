import Link from "next/link";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import { AppFaq } from "./app-faq";
import styles from "./app-page.module.css";
import type { AppPageFacts } from "./page-model";

const DOCUMENTS = [
  { id: "offer", href: "/legal/offer" },
  { id: "privacy", href: "/legal/privacy" },
  { id: "support", href: "/legal/support" },
] as const;

/** The questions and the documents of the app, under the instructions. */
export const PageEnd = ({ facts }: { facts: AppPageFacts }): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <>
      <AppFaq facts={facts} />
      <nav
        aria-label={t("docsLabel")}
        className={`${shared.wrap} ${styles.documents} ${styles.end}`}
      >
        {DOCUMENTS.map(({ id, href }) => (
          <Link
            className={shared.textLink}
            href={href}
            key={id}
            prefetch={false}
          >
            {t(id)}
          </Link>
        ))}
      </nav>
    </>
  );
};
