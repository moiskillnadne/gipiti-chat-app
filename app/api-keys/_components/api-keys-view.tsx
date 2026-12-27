"use client";

import { useState } from "react";
import { CreateKeyFlow } from "@/app/account/api-keys/_components/create-key-flow";
import {
  type KeyDialogState,
  KeyDialogs,
} from "@/app/account/api-keys/_components/key-dialogs";
import { useApiKeys } from "@/app/account/api-keys/_components/use-api-keys";
import { useNow } from "@/app/account/api-keys/_components/use-now";
import {
  type CreateBlock,
  isPaymentThresholdMet,
  resolveAccessView,
  resolveCreateBlock,
} from "@/app/account/api-keys/_lib/key-view";
import type { ApiKeyListDto, MoneyDto } from "@/client/shared/api/types";
import styles from "@/components/api-docs/api-keys.module.css";
import dash from "@/components/billing/dashboard.module.css";
import { formatMoney } from "@/lib/billing/format-money";
import { useTranslations } from "@/lib/i18n/translate";
import { ApiKeysEmptyState } from "./api-keys-empty-state";
import { ApiKeysGate, ApiKeysUnavailable } from "./api-keys-gate";
import { ApiKeysHeader } from "./api-keys-header";
import { ApiKeysListCard } from "./api-keys-list-card";
import { ConnectionCard } from "./connection-card";

type ApiKeysViewProps = {
  initialData: ApiKeyListDto;
  email: string | null;
  balanceTotal: MoneyDto | null;
  currencyCode: string;
  minorUnits: number;
  /** Whether a top-up is possible for this user (the balance is in RUB). */
  canTopUp: boolean;
  /** When the server rendered the page (ISO), the clock's first reading. */
  renderedAt: string;
};

export function ApiKeysView({
  initialData,
  email,
  balanceTotal,
  currencyCode,
  minorUnits,
  canTopUp,
  renderedAt,
}: ApiKeysViewProps) {
  const t = useTranslations("apiKeys");
  const { data, error, mutate } = useApiKeys(initialData);
  const now = useNow(renderedAt);
  const [dialog, setDialog] = useState<KeyDialogState>({ kind: "closed" });
  const [isCreating, setIsCreating] = useState(false);

  const list = data ?? initialData;
  const accessView = resolveAccessView(list.access.state);
  const createBlock: CreateBlock = resolveCreateBlock(list);
  const hasKeys = list.items.length > 0;
  // A key that already exists must stay manageable (and revocable) when the
  // balance runs out, so the gate shows only to an account with no keys.
  const isGateShown = accessView !== "available" && !hasKeys;
  const isListShown = hasKeys;
  const balance = balanceTotal ?? { amountMinor: 0, currencyCode };
  const { payments } = list.access;
  const paidText = payments ? formatMoney(payments.paid, minorUnits) : "";
  const requiredText = payments
    ? formatMoney(payments.required, minorUnits)
    : "";

  const renderBody = () => {
    if (isListShown) {
      return (
        <>
          <ApiKeysListCard
            list={list}
            minorUnits={minorUnits}
            now={now}
            onOpenDetails={(keyId) => setDialog({ kind: "details", keyId })}
            onRevoke={(keyId) => setDialog({ kind: "revoke", keyId })}
          />
          <ConnectionCard baseUrl={list.baseUrl} />
        </>
      );
    }
    if (!isGateShown) {
      return (
        <ApiKeysEmptyState
          canCreate={createBlock === "none"}
          onCreate={() => setIsCreating(true)}
        />
      );
    }
    if (accessView === "gate") {
      return (
        <ApiKeysGate
          balanceText={formatMoney(balance, minorUnits)}
          canTopUp={canTopUp}
          email={email}
          hasBalance={balance.amountMinor > 0}
          isEmailVerified={list.access.state !== "email_not_verified"}
          isPaymentMet={isPaymentThresholdMet(list.access)}
          paidText={paidText}
          requiredText={requiredText}
        />
      );
    }

    return <ApiKeysUnavailable />;
  };

  return (
    <main className={dash.body}>
      <ApiKeysHeader
        canTopUp={canTopUp}
        createBlock={createBlock}
        hasCreateButton={hasKeys}
        maxKeys={list.limits.maxKeys}
        onCreate={() => setIsCreating(true)}
        paidText={paidText}
        requiredText={requiredText}
      />

      <div className={dash.grid}>
        {error && (
          <div className={styles.loadError} role="alert">
            <span>{t("list.loadError")}</span>
            <button
              className={`${dash.btn} ${dash.btnOutline} ${dash.btnSm}`}
              onClick={() => mutate()}
              type="button"
            >
              {t("list.retry")}
            </button>
          </div>
        )}

        {renderBody()}

        {accessView === "available" && (
          <p className={dash.footnote}>
            {t("footnote", { max: list.limits.maxKeys })}
          </p>
        )}
      </div>

      {isCreating && (
        <CreateKeyFlow
          baseUrl={list.baseUrl}
          currencyCode={currencyCode}
          email={email}
          minorUnits={minorUnits}
          onClose={() => setIsCreating(false)}
        />
      )}
      <KeyDialogs
        currencyCode={currencyCode}
        dialog={dialog}
        items={list.items}
        minorUnits={minorUnits}
        now={now}
        onChange={setDialog}
      />
    </main>
  );
}
