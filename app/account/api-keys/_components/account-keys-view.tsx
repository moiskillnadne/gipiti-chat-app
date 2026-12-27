"use client";

import { useEffect, useState } from "react";
import { CreateKeyFlow } from "@/app/account/api-keys/_components/create-key-flow";
import {
  type KeyDialogState,
  KeyDialogs,
} from "@/app/account/api-keys/_components/key-dialogs";
import { useApiKeys } from "@/app/account/api-keys/_components/use-api-keys";
import { useNow } from "@/app/account/api-keys/_components/use-now";
import {
  isPaymentThresholdMet,
  resolveAccessView,
  resolveCreateBlock,
} from "@/app/account/api-keys/_lib/key-view";
import type { ApiKeyListDto, MoneyDto } from "@/client/shared/api/types";
import { formatMoney } from "@/lib/billing/format-money";
import { useTranslations } from "@/lib/i18n/translate";
import {
  SECTION_TITLE_ID,
  SectionHeader,
} from "../../_components/section-header";
import { LoadError } from "../../spending/_components/load-error";
import { ConnectionGroup } from "./connection-group";
import { CreateButton } from "./create-button";
import { CreateNote } from "./create-note";
import { ActiveKeys, RevokedKeys } from "./key-lists";
import { KeysEmpty } from "./keys-empty";
import { KeysGate, KeysUnavailable } from "./keys-gate";
import { useColumnRefresh } from "./use-column-refresh";
import { useFocusReturn } from "./use-focus-return";

export function AccountKeysView({
  initialData,
  email,
  balance,
  currencyCode,
  minorUnits,
  canTopUp,
  renderedAt,
}: {
  initialData: ApiKeyListDto;
  email: string | null;
  balance: MoneyDto | null;
  currencyCode: string;
  minorUnits: number;
  canTopUp: boolean;
  renderedAt: string;
}) {
  const t = useTranslations("account.apiKeys");
  const tList = useTranslations("apiKeys.list");
  const { data, error, mutate } = useApiKeys(initialData);
  const now = useNow(renderedAt);
  const [dialog, setDialog] = useState<KeyDialogState>({ kind: "closed" });
  const [isCreating, setIsCreating] = useState(false);
  const isDialogOpen = isCreating || dialog.kind !== "closed";
  const rememberOpener = useFocusReturn(isDialogOpen);

  // The server payload may be older than the list kept here (the browser's Back
  // restores it), so it is never written over that list: the API is asked.
  // `initialData` changes on each server render, a top-up in the column too.
  useEffect(() => {
    if (initialData) {
      mutate();
    }
  }, [initialData, mutate]);

  const list = data ?? initialData;
  const column = useColumnRefresh();

  const accessView = resolveAccessView(list.access.state);
  const createBlock = resolveCreateBlock(list);
  const hasKeys = list.items.length > 0;
  const money = balance ?? { amountMinor: 0, currencyCode };
  const { payments } = list.access;
  const paidText = payments ? formatMoney(payments.paid, minorUnits) : "";
  const requiredText = payments
    ? formatMoney(payments.required, minorUnits)
    : "";

  const startCreating = (opener: HTMLElement): void => {
    rememberOpener(opener);
    setIsCreating(true);
  };
  // The revoked row is about to leave: the focus goes to the heading instead.
  const handleRevoked = (): void => {
    const title = document.getElementById(SECTION_TITLE_ID);
    if (title) {
      rememberOpener(title);
    }
    column.refreshNow();
  };
  const openDetails = (keyId: string, opener: HTMLElement): void => {
    rememberOpener(opener);
    setDialog({ kind: "details", keyId });
  };

  // Without keys: the empty state, or what still stands in the way.
  const renderStart = () => {
    if (accessView === "available") {
      return (
        <KeysEmpty
          canCreate={createBlock === "none"}
          onCreate={startCreating}
        />
      );
    }
    if (accessView !== "gate") {
      return <KeysUnavailable />;
    }

    return (
      <KeysGate
        balanceText={formatMoney(money, minorUnits)}
        canTopUp={canTopUp}
        email={email}
        hasBalance={money.amountMinor > 0}
        isEmailVerified={list.access.state !== "email_not_verified"}
        isPaymentMet={isPaymentThresholdMet(list.access)}
        paidText={paidText}
        requiredText={requiredText}
      />
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <SectionHeader
        action={
          hasKeys ? (
            <CreateButton
              isBlocked={createBlock !== "none"}
              onCreate={startCreating}
            />
          ) : undefined
        }
        title={t("title")}
      />
      {error && (
        <LoadError
          error={error}
          onRetry={() => mutate()}
          title={tList("loadError")}
        />
      )}
      {hasKeys && createBlock !== "none" && (
        <CreateNote
          block={createBlock}
          canTopUp={canTopUp}
          maxKeys={list.limits.maxKeys}
          paidText={paidText}
          requiredText={requiredText}
        />
      )}
      {hasKeys ? (
        <ActiveKeys
          list={list}
          minorUnits={minorUnits}
          now={now}
          onOpen={openDetails}
        />
      ) : (
        renderStart()
      )}
      <ConnectionGroup baseUrl={list.baseUrl} />
      {hasKeys && (
        <RevokedKeys list={list} minorUnits={minorUnits} onOpen={openDetails} />
      )}

      {isCreating && (
        <CreateKeyFlow
          baseUrl={list.baseUrl}
          currencyCode={currencyCode}
          email={email}
          minorUnits={minorUnits}
          onClose={() => {
            setIsCreating(false);
            column.refreshIfCreated();
          }}
          onCreated={column.markCreated}
        />
      )}
      <KeyDialogs
        currencyCode={currencyCode}
        dialog={dialog}
        items={list.items}
        minorUnits={minorUnits}
        now={now}
        onChange={setDialog}
        onRevoked={handleRevoked}
      />
    </div>
  );
}
