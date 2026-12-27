"use client";

import Link from "next/link";
import type { CreateBlock } from "@/app/account/api-keys/_lib/key-view";
import {
  BALANCE_PATH,
  MANAGE_SUBSCRIPTION_PATH,
} from "@/app/account/api-keys/_lib/paths";
import styles from "@/components/api-docs/api-keys.module.css";
import dash from "@/components/billing/dashboard.module.css";
import { PlusIcon } from "@/components/billing/icons";
import { useTranslations } from "@/lib/i18n/translate";

const NOTE_KEY_BY_BLOCK = {
  limit: "limitReached",
  no_balance: "noBalanceNote",
  purchase_required: "purchaseNote",
  email_not_verified: "emailNote",
  unavailable: "unavailableNote",
} as const satisfies Record<Exclude<CreateBlock, "none">, string>;

type ApiKeysHeaderProps = {
  /** Whether the create button belongs on this screen at all. */
  hasCreateButton: boolean;
  createBlock: CreateBlock;
  maxKeys: number;
  /** The paid and required amounts as the page formats them, e.g. "5 ₽". */
  paidText: string;
  requiredText: string;
  /** Whether a top-up is possible for this user (decided by the page). */
  canTopUp: boolean;
  onCreate: () => void;
};

export function ApiKeysHeader({
  hasCreateButton,
  createBlock,
  maxKeys,
  paidText,
  requiredText,
  canTopUp,
  onCreate,
}: ApiKeysHeaderProps) {
  const t = useTranslations("apiKeys.header");
  const noteId = "api-keys-create-note";

  return (
    <header className={dash.head}>
      <div>
        <h1 className={dash.headTitle}>
          {t("title")} <em>{t("titleEm")}</em>
        </h1>
        <p className={dash.headLede}>{t("lede")}</p>
      </div>

      {hasCreateButton && (
        <div className={styles.headActions}>
          <button
            aria-describedby={createBlock === "none" ? undefined : noteId}
            className={`${dash.btn} ${dash.btnPrimary}`}
            disabled={createBlock !== "none"}
            onClick={onCreate}
            type="button"
          >
            <PlusIcon />
            {t("create")}
          </button>
          {createBlock !== "none" && (
            <p className={styles.limitNote} id={noteId}>
              {t(NOTE_KEY_BY_BLOCK[createBlock], {
                limit: maxKeys,
                paid: paidText,
                required: requiredText,
              })}
              {createBlock === "purchase_required" && (
                <>
                  {" "}
                  {canTopUp && (
                    <>
                      <Link href={BALANCE_PATH}>{t("topUpLink")}</Link>
                      {" · "}
                    </>
                  )}
                  <Link href={MANAGE_SUBSCRIPTION_PATH}>
                    {t("subscribeLink")}
                  </Link>
                </>
              )}
            </p>
          )}
        </div>
      )}
    </header>
  );
}
