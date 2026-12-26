"use client";

import dash from "@/app/subscription/_components/dashboard.module.css";
import type { IntegrationDto } from "@/client/shared/api/types";
import { IntegrationIcon } from "@/components/integrations/integration-icon";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

const DESCRIPTION_KEYS = {
  gmail: "services.gmail",
  google_calendar: "services.google_calendar",
  linear: "services.linear",
} as const;

type IntegrationRowProps = {
  integration: IntegrationDto;
  canConnect: boolean;
  isBusy: boolean;
  isAnyBusy: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
};

export function IntegrationRow({
  integration,
  canConnect,
  isBusy,
  isAnyBusy,
  onConnect,
  onDisconnect,
}: IntegrationRowProps) {
  const t = useTranslations("integrations");
  const { provider, name, status, accountLabel } = integration;
  const isConnected = status !== "not_connected";
  const mustReconnect = status === "needs_reauth";
  const description = Object.hasOwn(DESCRIPTION_KEYS, provider)
    ? t(DESCRIPTION_KEYS[provider as keyof typeof DESCRIPTION_KEYS])
    : null;

  return (
    <li
      className="flex flex-wrap items-center gap-x-4 gap-y-3 border-rule border-b py-4 last:border-b-0"
      data-testid={`integration-${provider}`}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-paper-2 text-ink-2">
        <IntegrationIcon provider={provider} />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-medium text-[15px] text-ink">{name}</p>
        {description ? (
          <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>
        ) : null}
        {isConnected ? (
          <p
            className={cn(
              "mt-1 text-[12px] [overflow-wrap:anywhere]",
              mustReconnect ? "text-danger-ink" : "text-success-ink"
            )}
          >
            {mustReconnect ? t("status.needsReauth") : t("status.connected")}
            {accountLabel ? ` · ${accountLabel}` : null}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2">
        {!isConnected || mustReconnect ? (
          <button
            className={`${dash.btn} ${dash.btnPrimary} ${dash.btnSm}`}
            disabled={!canConnect || isAnyBusy}
            onClick={onConnect}
            type="button"
          >
            {isBusy ? t("opening") : t(mustReconnect ? "reconnect" : "connect")}
          </button>
        ) : null}
        {isConnected ? (
          <button
            className={`${dash.btn} ${dash.btnOutline} ${dash.btnSm}`}
            disabled={isAnyBusy}
            onClick={onDisconnect}
            type="button"
          >
            {t("disconnect")}
          </button>
        ) : null}
      </div>
    </li>
  );
}
