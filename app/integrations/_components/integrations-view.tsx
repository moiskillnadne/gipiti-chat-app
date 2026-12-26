"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR from "swr";
import dash from "@/app/subscription/_components/dashboard.module.css";
import { api } from "@/client/shared/api/orpc-client";
import { INTEGRATIONS_SWR_KEY } from "@/client/shared/api/swr-keys";
import type {
  IntegrationDto,
  IntegrationListDto,
} from "@/client/shared/api/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import type { ConnectionNotice } from "../_lib/connection-notice";
import { IntegrationRow } from "./integration-row";
import { useIntegrationActions } from "./use-integration-actions";

type IntegrationsViewProps = {
  initialData: IntegrationListDto;
  notice: ConnectionNotice | null;
};

export function IntegrationsView({
  initialData,
  notice,
}: IntegrationsViewProps) {
  const t = useTranslations("integrations");
  const tCommon = useTranslations("common.buttons");
  const { data = initialData } = useSWR<IntegrationListDto>(
    INTEGRATIONS_SWR_KEY,
    () => api.me.integrations.list(),
    { fallbackData: initialData, revalidateIfStale: false }
  );
  const { busyProvider, connect, disconnect } = useIntegrationActions();
  const [leaving, setLeaving] = useState<IntegrationDto | null>(null);
  const canConnect = data.access.state === "available";

  // A reload must not say "connected" again.
  useEffect(() => {
    if (notice) {
      window.history.replaceState(null, "", "/integrations");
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
    <div className={dash.grid}>
      {noticeText ? (
        <output
          className={cn(
            "block rounded-md px-4 py-3 text-[13px]",
            notice?.kind === "failed"
              ? "bg-danger-soft text-danger-ink"
              : "bg-success-soft text-success-ink"
          )}
        >
          {noticeText}
        </output>
      ) : null}

      {canConnect ? null : (
        <p className="rounded-md bg-paper-2 px-4 py-3 text-[13px] text-ink-2">
          {t("purchaseRequired")}{" "}
          <Link
            className="text-ink underline underline-offset-2"
            href="/subscription"
          >
            {t("topUp")}
          </Link>
        </p>
      )}

      <section className={dash.card}>
        {data.items.length === 0 ? (
          <p className="text-[13px] text-ink-3">{t("empty")}</p>
        ) : (
          <ul className="-my-4">
            {data.items.map((integration) => (
              <IntegrationRow
                canConnect={canConnect}
                integration={integration}
                isAnyBusy={busyProvider !== null}
                isBusy={busyProvider === integration.provider}
                key={integration.provider}
                onConnect={() => connect(integration.provider)}
                onDisconnect={() => setLeaving(integration)}
              />
            ))}
          </ul>
        )}
      </section>

      <p className="text-[13px] text-ink-3 leading-relaxed">{t("footnote")}</p>

      <AlertDialog
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setLeaving(null);
          }
        }}
        open={leaving !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("disconnectTitle", { name: leaving?.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("disconnectText")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (leaving) {
                  disconnect(leaving.provider);
                }
              }}
            >
              {t("disconnect")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
