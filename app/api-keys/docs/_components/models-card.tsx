import dash from "@/app/subscription/_components/dashboard.module.css";
import { formatMoneyOrDash } from "@/app/subscription/_lib/format-money";
import type { ApiModelDto } from "@/client/shared/api/types";
import { getTranslations } from "@/lib/i18n/translate";
import { groupModelsByProvider } from "../_lib/group-models-by-provider";
import { CopyIdButton } from "./copy-id-button";
import styles from "./docs.module.css";

type ModelsCardProps = {
  /** `null` when the prices could not be read. */
  models: ApiModelDto[] | null;
  minorUnits: number;
  /** Provider ids in the order the catalog lists them. */
  providerOrder: readonly string[];
};

/** Model ids with prices per million tokens, grouped by provider. */
export async function ModelsCard({
  models,
  minorUnits,
  providerOrder,
}: ModelsCardProps) {
  const t = await getTranslations("apiKeys.docs.models");
  const tProviders = await getTranslations("modelList.providers");
  const providerLabel = (provider: string | null): string =>
    provider && providerOrder.includes(provider)
      ? tProviders(provider)
      : (provider ?? t("otherProvider"));
  const groups = models ? groupModelsByProvider(models, providerOrder) : [];

  return (
    <section aria-labelledby="docs-models-title" className={dash.card}>
      <div className={dash.cardHead}>
        <h2 className={dash.cardTitle} id="docs-models-title">
          {t("title")}
        </h2>
        <span className={dash.cardMeta}>{t("meta")}</span>
      </div>

      {models === null && (
        <p className={styles.unavailable}>{t("unavailable")}</p>
      )}
      {models?.length === 0 && <p className={styles.note}>{t("empty")}</p>}

      {groups.length > 0 && (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{t("colId")}</th>
                <th className={styles.numeric} scope="col">
                  {t("colInput")}
                </th>
                <th className={styles.numeric} scope="col">
                  {t("colOutput")}
                </th>
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.provider ?? "other"}>
                <tr className={styles.providerRow}>
                  <td colSpan={3}>{providerLabel(group.provider)}</td>
                </tr>
                {group.models.map((model) => (
                  <tr key={model.id}>
                    <td>
                      <span className={styles.idCell}>
                        <span translate="no">{model.id}</span>
                        <CopyIdButton
                          ariaLabel={t("copyAria", { id: model.id })}
                          value={model.id}
                        />
                      </span>
                    </td>
                    <td className={styles.numeric}>
                      {formatMoneyOrDash(
                        model.inputPricePerMillion,
                        minorUnits
                      )}
                    </td>
                    <td className={styles.numeric}>
                      {formatMoneyOrDash(
                        model.outputPricePerMillion,
                        minorUnits
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}

      <p className={styles.note}>{t("priceNote")}</p>
      <p className={styles.note}>{t("rateNote")}</p>
      <p className={styles.note}>{t("textOnly")}</p>
    </section>
  );
}
