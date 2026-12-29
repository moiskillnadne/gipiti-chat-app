import type { ReactElement } from "react";

import {
  REQUISITES_SECTIONS,
  requisitesLinkProps,
} from "@/app/(legal)/legal/requisites/_lib/requisites-sections";
import { getTranslations } from "@/lib/i18n/server-translate";

import shared from "../shared.module.css";
import styles from "./legal.module.css";
import { LegalShell } from "./legal-shell";

export const RequisitesView = async (): Promise<ReactElement> => {
  const t = await getTranslations("legal.requisites");

  return (
    <LegalShell path="/legal/requisites" title={t("title")}>
      <div className={styles.requisites}>
        {REQUISITES_SECTIONS.map(({ id, rows }) => (
          <section key={id}>
            <h2 className={styles.groupTitle}>{t(`sections.${id}`)}</h2>
            <dl className={styles.rows}>
              {rows.map(({ field, link }) => (
                <div key={field}>
                  <dt>{t(`fields.${field}`)}</dt>
                  <dd>
                    {link ? (
                      <a
                        className={shared.textLink}
                        href={
                          requisitesLinkProps(link, t(`values.${field}`)).href
                        }
                        rel={
                          requisitesLinkProps(link, t(`values.${field}`)).rel
                        }
                        target={
                          requisitesLinkProps(link, t(`values.${field}`)).target
                        }
                      >
                        {t(`values.${field}`)}
                      </a>
                    ) : (
                      t(`values.${field}`)
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </LegalShell>
  );
};
