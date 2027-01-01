import { Plus } from "lucide-react";
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";

import { TrackedDetails } from "@/components/analytics/tracked-details";
import faqStyles from "@/components/site-v2/faq.module.css";
import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import { CopyButton } from "./copy-button";
import type { AppPageFacts } from "./page-model";

const ANALYTICS_PAGE = "app";

const Checksum = ({
  label,
  sum,
}: {
  label: string;
  sum: string;
}): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <div className={styles.checksum}>
      <div>
        <span>{label}</span>
        <code>{sum}</code>
      </div>
      <CopyButton
        className={styles.softButton}
        labels={{
          copy: t("copy"),
          copied: t("copied"),
          failed: t("copyFailed"),
        }}
        value={sum}
      />
    </div>
  );
};

/** The questions of the page; one of them holds the checksums of the files. */
export const AppFaq = ({ facts }: { facts: AppPageFacts }): ReactElement => {
  const t = useTranslations("appPage.faq");
  const title = useTranslations("appPage")("faqTitle");
  const { mainFile, oldFile, android } = facts;
  const installHint = [
    t("installNeeds", { android }),
    ...(oldFile ? [t("installOld")] : []),
    t("installRest"),
  ].join(" ");

  const items: { id: string; question: string; answer: ReactNode }[] = [
    {
      id: "no_store",
      question: t("storeQuestion"),
      answer: <p>{t("storeAnswer")}</p>,
    },
    {
      id: "updates",
      question: t("updateQuestion"),
      answer: <p>{t("updateAnswer")}</p>,
    },
    {
      id: "same_account",
      question: t("accountQuestion"),
      answer: <p>{t("accountAnswer")}</p>,
    },
    {
      id: "verify_file",
      question: t("verifyQuestion"),
      answer: (
        <>
          <p>{t(oldFile ? "verifyAnswer" : "verifyAnswerOne")}</p>
          <Checksum label={t("mainSum")} sum={mainFile.sha256} />
          {oldFile && <Checksum label={t("oldSum")} sum={oldFile.sha256} />}
          <p>{t("sumMismatch")}</p>
        </>
      ),
    },
    {
      id: "permissions",
      question: t("permissionsQuestion"),
      answer: <p>{t("permissionsAnswer")}</p>,
    },
    {
      id: "install_fails",
      question: t("installQuestion"),
      answer: <p>{installHint}</p>,
    },
    {
      id: "delete_account",
      question: t("deleteQuestion"),
      answer: (
        <p>
          {t("deleteBefore")}{" "}
          <Link href="/account-deletion" prefetch={false}>
            {t("deleteLink")}
          </Link>
          {t("deleteAfter")}
        </p>
      ),
    },
    {
      id: "iphone",
      question: t("iphoneQuestion"),
      answer: <p>{t("iphoneAnswer")}</p>,
    },
  ];

  return (
    <section
      className={`${shared.wrap} ${shared.section} ${faqStyles.faq}`}
      id="faq"
    >
      <h2 className={shared.heading}>{title}</h2>
      <div className={`${faqStyles.list} ${styles.questions}`}>
        {items.map(({ id, question, answer }) => (
          <TrackedDetails key={id} page={ANALYTICS_PAGE} question={id}>
            <summary>
              {question}
              <Plus aria-hidden="true" size={20} />
            </summary>
            <div className={styles.answer}>{answer}</div>
          </TrackedDetails>
        ))}
      </div>
    </section>
  );
};
