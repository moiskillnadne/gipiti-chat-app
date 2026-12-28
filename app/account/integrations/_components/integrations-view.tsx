"use client";

import { useEffect } from "react";
import useSWR from "swr";

import {
  ActionLink,
  TopUpAction,
} from "@/app/account/_components/access-links";
import { ConfirmDialog } from "@/app/account/_components/confirm-dialog";
import { api } from "@/client/shared/api/orpc-client";
import { INTEGRATIONS_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { IntegrationListDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import type { ConnectionNotice } from "../_lib/connection-notice";
import { buildDisconnectText } from "../_lib/disconnect-text";
import { IntegrationRequestRow } from "./integration-request-row";
import { IntegrationRow } from "./integration-row";
import { TokenDialog } from "./token-dialog";
import { useDisconnectDialog } from "./use-disconnect-dialog";
import { useIntegrationActions } from "./use-integration-actions";
import { useTokenDialog } from "./use-token-dialog";

// Says what an account can buy: a balance not in roubles cannot buy the plan.
const SUBSCRIPTION_HREF = "/account/subscription";
const CARD_CLASS = "rounded-[16px] border border-rule bg-card";

type IntegrationsViewProps = {
  initialData: IntegrationListDto;
  notice: ConnectionNotice | null;
  /** Whether the account's column has a top-up button. */
  canTopUp: boolean;
};

export function IntegrationsView({
  initialData,
  notice,
  canTopUp,
}: IntegrationsViewProps) {
  const t = useTranslations("integrations");
  const { data = initialData, mutate } = useSWR<IntegrationListDto>(
    INTEGRATIONS_SWR_KEY,
    () => api.me.integrations.list(),
    { fallbackData: initialData, revalidateIfStale: false }
  );
  const { busyProvider, connect, disconnect, showError } =
    useIntegrationActions();
  const dialog = useDisconnectDialog(disconnect);
  const tokenDialog = useTokenDialog(showError);
  const canConnect = data.access.state === "available";

  // The server payload may be older than the list kept here (the browser's Back
  // restores it), so it is never written over that list: the API is asked.
  // `initialData` changes on each server render, a top-up in the column too.
  useEffect(() => {
    if (initialData) {
      mutate();
    }
  }, [initialData, mutate]);

  // A reload must not say "connected" again.
  useEffect(() => {
    if (notice) {
      window.history.replaceState(null, "", "/account/integrations");
    }
  }, [notice]);

  const connectedName =
    notice?.kind === "connected"
      ? data.items.find(({ provider }) => provider === notice.provider)?.name
      : undefined;
  const noticeText =
    notice?.kind === "failed"
      ? t(`failures.${notice.reason}`)
      : connectedName && t("connectedNotice", { name: connectedName });

  return (
    <div className="flex flex-col gap-5">
      {noticeText ? (
        <output
          className={cn(
            "block rounded-[16px] px-4 py-3 text-sm leading-[1.45]",
            notice?.kind === "failed"
              ? "bg-danger-soft text-danger-ink"
              : "bg-success-soft text-success-ink"
          )}
        >
          {noticeText}
        </output>
      ) : null}

      {canConnect ? null : (
        <div className={cn(CARD_CLASS, "flex flex-col items-start gap-3 p-4")}>
          <p className="text-ink-2 text-sm leading-[1.5]">
            {t("purchaseRequired")}
          </p>
          {canTopUp ? (
            <TopUpAction isPrimary label={t("topUp")} />
          ) : (
            <ActionLink
              href={SUBSCRIPTION_HREF}
              isPrimary
              label={t("aboutSubscription")}
            />
          )}
        </div>
      )}

      <ul className={cn(CARD_CLASS, "overflow-hidden")}>
        {data.items.length === 0 ? (
          <li className="border-rule border-b p-4 text-ink-3 text-sm">
            {t("empty")}
          </li>
        ) : (
          data.items.map((integration) => (
            <IntegrationRow
              canConnect={canConnect}
              integration={integration}
              isAnyBusy={busyProvider !== null}
              isBusy={busyProvider === integration.provider}
              key={integration.provider}
              onConnect={(opener) =>
                integration.connectMethod === "token"
                  ? tokenDialog.open(integration, opener)
                  : connect(integration.provider)
              }
              onDisconnect={(opener) => dialog.open(integration, opener)}
            />
          ))
        )}
        <IntegrationRequestRow />
      </ul>

      <p className="px-4 text-[13px] text-ink-3 leading-[1.45]">
        {t("footnote")}
      </p>

      {/* A failure is told by the toast of the actions; the dialog stays. */}
      <ConfirmDialog
        actionLabel={t("disconnect")}
        description={buildDisconnectText(t, dialog.leaving)}
        isDanger
        isOpen={dialog.isOpen}
        isPending={busyProvider !== null}
        onCloseAutoFocus={dialog.restoreFocus}
        onConfirm={dialog.confirm}
        onOpenChange={dialog.setIsOpen}
        title={t("disconnectTitle", { name: dialog.leaving?.name ?? "" })}
      />
      <TokenDialog dialog={tokenDialog} />
    </div>
  );
}
