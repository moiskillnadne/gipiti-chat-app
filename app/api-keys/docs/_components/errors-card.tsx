import dash from "@/app/subscription/_components/dashboard.module.css";
import { getTranslations } from "@/lib/i18n/translate";
import { ERROR_ROWS } from "../_lib/error-rows";
import styles from "./docs.module.css";
import { RichLine } from "./rich-line";

/** What each answer of the API means and what to do about it. */
export async function ErrorsCard() {
  const t = await getTranslations("apiKeys.docs.errors");
  const tRows = await getTranslations("apiKeys.docs.errors.rows");

  return (
    <section
      aria-labelledby="docs-errors-title"
      className={`${dash.card} ${styles.fullWidth}`}
    >
      <div className={dash.cardHead}>
        <h2 className={dash.cardTitle} id="docs-errors-title">
          {t("title")}
        </h2>
        <span className={dash.cardMeta}>{t("meta")}</span>
      </div>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{t("colStatus")}</th>
            <th scope="col">{t("colCode")}</th>
            <th scope="col">{t("colWhat")}</th>
          </tr>
        </thead>
        <tbody>
          {ERROR_ROWS.map((row) => (
            <tr key={row.messageKey}>
              <td className={styles.errorStatus}>{row.status}</td>
              <td className={styles.errorCode} translate="no">
                {row.code ?? t("noCode")}
              </td>
              <td>
                <RichLine message={tRows(row.messageKey)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
