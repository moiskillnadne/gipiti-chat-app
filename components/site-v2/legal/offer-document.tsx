import type { ReactElement } from "react";

import {
  isSubheading,
  OFFER_SECTIONS,
} from "@/app/(legal)/legal/offer/_lib/offer-sections";
import { getTranslations } from "@/lib/i18n/server-translate";

import { DocumentView } from "./document-view";
import styles from "./legal.module.css";
import { LegalShell } from "./legal-shell";

/** «5.2. Текст»: the number hangs beside the clause. */
const NUMBERED_CLAUSE = /^(\d+\.\d+\.)\s+(.*)$/s;

const Clause = ({ text }: { text: string }): ReactElement => {
  const [, number, rest] = text.match(NUMBERED_CLAUSE) ?? [];

  return number ? (
    <p className={styles.clause}>
      <span>{number}</span> {rest}
    </p>
  ) : (
    <p>{text}</p>
  );
};

export const OfferDocument = async (): Promise<ReactElement> => {
  const t = await getTranslations("legal.offer");
  const sections = OFFER_SECTIONS.map(({ id, parts }) => ({
    id,
    title: t(`sections.${id}.title`),
    content: parts.map((part) => {
      const text = t(`sections.${id}.${part}`);

      return isSubheading(part) ? (
        <h3 key={part}>{text}</h3>
      ) : (
        <Clause key={part} text={text} />
      );
    }),
  }));

  return (
    <LegalShell
      lead={t("effectiveDate")}
      path="/legal/offer"
      title={t("title")}
    >
      <DocumentView sections={sections} />
    </LegalShell>
  );
};
