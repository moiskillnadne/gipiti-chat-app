import dash from "@/app/subscription/_components/dashboard.module.css";
import { ERROR_ROWS } from "@/lib/api-docs/error-rows";
import {
  API_KEYS_MIN_PAID_MAJOR_UNITS,
  RUB_MINOR_UNITS,
} from "@/lib/billing/constants";
import { formatCurrency, majorToMinorUnits } from "@/lib/billing/money";
import { getTranslations } from "@/lib/i18n/translate";
import styles from "./docs.module.css";
import { RichLine } from "./rich-line";

/** What each answer of the API means and what to do about it. */
export async function ErrorsCard() {
  const t = await getTranslations("apiKeys.docs.errors");
  const tRows = await getTranslations("apiKeys.docs.errors.rows");
  const requiredText = formatCurrency(
    majorToMinorUnits(API_KEYS_MIN_PAID_MAJOR_UNITS, RUB_MINOR_UNITS),
    "RUB",
    RUB_MINOR_UNITS
  );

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
      <div className={styles.tableScroll}>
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
                  <RichLine
                    message={tRows(row.messageKey, { required: requiredText })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
