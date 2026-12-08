"use client";

import Link from "next/link";
import dash from "@/app/subscription/_components/dashboard.module.css";
import { PlusIcon } from "@/app/subscription/_components/icons";
import { useTranslations } from "@/lib/i18n/translate";
import type { CreateBlock } from "../_lib/key-view";
import { MANAGE_SUBSCRIPTION_PATH } from "../_lib/paths";
import styles from "./api-keys.module.css";

const NOTE_KEY_BY_BLOCK = {
  limit: "limitReached",
  no_balance: "noBalanceNote",
  subscription_required: "subscriptionNote",
  email_not_verified: "emailNote",
  unavailable: "unavailableNote",
} as const satisfies Record<Exclude<CreateBlock, "none">, string>;

type ApiKeysHeaderProps = {
  /** Whether the create button belongs on this screen at all. */
  hasCreateButton: boolean;
  createBlock: CreateBlock;
  maxKeys: number;
  onCreate: () => void;
};

export function ApiKeysHeader({
  hasCreateButton,
  createBlock,
  maxKeys,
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
              {t(NOTE_KEY_BY_BLOCK[createBlock], { limit: maxKeys })}
              {createBlock === "subscription_required" && (
                <>
                  {" "}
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
