"use client";

import type { MouseEvent } from "react";

import { buildActionClass } from "@/app/account/_components/access-links";
import type { IntegrationDto } from "@/client/shared/api/types";
import { IntegrationIcon } from "@/components/integrations/integration-icon";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

const DESCRIPTION_KEYS = {
  gmail: "services.gmail",
  google_calendar: "services.google_calendar",
  linear: "services.linear",
  yougile: "services.yougile",
  kaiten: "services.kaiten",
  planfix: "services.planfix",
  bitrix24: "services.bitrix24",
  mpstats: "services.mpstats",
  yandex_disk: "services.yandex_disk",
} as const;

const BUSY_CLASS = "disabled:cursor-not-allowed disabled:opacity-50";

type IntegrationRowProps = {
  integration: IntegrationDto;
  canConnect: boolean;
  isBusy: boolean;
  isAnyBusy: boolean;
  onConnect: (opener: HTMLButtonElement) => void;
  onDisconnect: (opener: HTMLButtonElement) => void;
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
  const connectLabel = isBusy
    ? t("opening")
    : t(mustReconnect ? "reconnect" : "connect");
  // Every row has the same words: the name of each button says which service.
  const nameAction = (action: string): string => `${action}: ${name}`;
  const description = Object.hasOwn(DESCRIPTION_KEYS, provider)
    ? t(DESCRIPTION_KEYS[provider as keyof typeof DESCRIPTION_KEYS])
    : null;

  return (
    <li
      className="flex flex-col gap-3 border-rule border-b p-4 last:border-b-0 sm:flex-row sm:items-center sm:gap-4"
      data-testid={`integration-${provider}`}
    >
      <div className="flex min-w-0 flex-1 gap-3.5">
        <span className="flex w-[22px] shrink-0 justify-center pt-0.5 text-ink-2">
          <IntegrationIcon provider={provider} size={20} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-base leading-[1.3] [overflow-wrap:anywhere]">
            {name}
          </p>
          {description ? (
            <p className="text-[13px] text-ink-3 leading-[1.4]">
              {description}
            </p>
          ) : null}
          {isConnected ? (
            <p
              className={cn(
                "text-[13px] leading-[1.4] [overflow-wrap:anywhere]",
                mustReconnect ? "text-danger-ink" : "text-success-ink"
              )}
            >
              {mustReconnect ? t("status.needsReauth") : t("status.connected")}
              {accountLabel ? ` · ${accountLabel}` : null}
            </p>
          ) : null}
        </div>
      </div>
      {/* Under the text on a narrow phone, in line with it. */}
      <div className="flex shrink-0 flex-wrap gap-2 pl-9 sm:pl-0">
        {!isConnected || mustReconnect ? (
          <button
            aria-label={nameAction(connectLabel)}
            className={cn(buildActionClass(true), BUSY_CLASS)}
            disabled={!canConnect || isAnyBusy}
            onClick={(event: MouseEvent<HTMLButtonElement>) =>
              onConnect(event.currentTarget)
            }
            type="button"
          >
            {connectLabel}
          </button>
        ) : null}
        {isConnected ? (
          <button
            aria-label={nameAction(t("disconnect"))}
            className={cn(buildActionClass(false), BUSY_CLASS)}
            disabled={isAnyBusy}
            onClick={(event: MouseEvent<HTMLButtonElement>) =>
              onDisconnect(event.currentTarget)
            }
            type="button"
          >
            {t("disconnect")}
          </button>
        ) : null}
      </div>
    </li>
  );
}
