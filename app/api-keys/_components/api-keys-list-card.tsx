"use client";

import type { ApiKeyListDto } from "@/client/shared/api/types";
import styles from "@/components/api-docs/api-keys.module.css";
import dash from "@/components/billing/dashboard.module.css";
import { formatMoneyOrDash } from "@/lib/billing/format-money";
import { useTranslations } from "@/lib/i18n/translate";
import { ApiKeyRow } from "./api-key-row";

type ApiKeysListCardProps = {
  list: ApiKeyListDto;
  minorUnits: number;
  now: Date;
  onOpenDetails: (keyId: string) => void;
  onRevoke: (keyId: string) => void;
};

export function ApiKeysListCard({
  list,
  minorUnits,
  now,
  onOpenDetails,
  onRevoke,
}: ApiKeysListCardProps) {
  const t = useTranslations("apiKeys.list");

  return (
    <section
      aria-labelledby="api-keys-list-title"
      className={`${dash.card} ${dash.cardTight}`}
    >
      <div className={`${dash.cardHead} ${styles.listHead}`}>
        <h2 className={dash.cardTitle} id="api-keys-list-title">
          {t("title")}
        </h2>
        <span className={`${dash.cardMeta} ${styles.metaGroup}`}>
          <span>
            {t("activeMeta", {
              active: list.summary.activeCount,
              max: list.limits.maxKeys,
            })}
          </span>
          <span>
            {t("spentMeta", {
              amount: formatMoneyOrDash(
                list.summary.spentThisMonth,
                minorUnits
              ),
            })}
          </span>
        </span>
      </div>

      <ul>
        {list.items.map((apiKey) => (
          <ApiKeyRow
            apiKey={apiKey}
            key={apiKey.id}
            minorUnits={minorUnits}
            now={now}
            onOpenDetails={onOpenDetails}
            onRevoke={onRevoke}
          />
        ))}
      </ul>
    </section>
  );
}
