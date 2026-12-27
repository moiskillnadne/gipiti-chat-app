"use client";

import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import {
  getApiErrorMessageKey,
  getApiErrorReason,
} from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { getIntegrationActionKey } from "@/client/shared/api/swr-keys";
import type { IntegrationActionDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";
import { formatToolName } from "@/lib/messages/format-tool-name";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import { ActionArguments } from "./action-arguments";
import { IntegrationIcon } from "./integration-icon";

const RUNNING_POLL_MS = 3000;

const STATE_KEYS = {
  running: "running",
  succeeded: "succeeded",
  failed: "failed",
  denied: "denied",
  expired: "expired",
  unknown: "unknown",
} as const;

const BAD_STATES = new Set(["failed", "unknown"]);

type IntegrationActionCardProps = {
  actionId: string;
  isReadonly: boolean;
};

/**
 * A change the model proposed in a connected service: what exactly would be
 * sent, and the two answers. Nothing happens until the user approves it.
 */
export const IntegrationActionCard = ({
  actionId,
  isReadonly,
}: IntegrationActionCardProps) => {
  const t = useTranslations("integrations.action");
  const tPage = useTranslations("integrations");
  const tErrors = useTranslations("errors");
  const [decision, setDecision] = useState<"approve" | "deny" | null>(null);
  const { data, error, mutate } = useSWR<IntegrationActionDto>(
    getIntegrationActionKey(actionId),
    () => api.me.integrations.actions.get({ actionId }),
    {
      // Another tab may be running it.
      refreshInterval: (latest) =>
        latest?.state === "running" ? RUNNING_POLL_MS : 0,
    }
  );

  const decide = async (next: "approve" | "deny"): Promise<void> => {
    setDecision(next);
    try {
      const decided = await api.me.integrations.actions.decide({
        actionId,
        decision: next,
      });
      await mutate(decided, { revalidate: false });
    } catch (failure) {
      const key = getApiErrorMessageKey(failure);
      if (getApiErrorReason(failure) === "purchase_required") {
        toast.error(tPage("purchaseRequired"));
      } else if (key) {
        toast.error(tErrors(key));
      }
      // The answer may have been lost after the change was made.
      await mutate();
    } finally {
      setDecision(null);
    }
  };

  if (!data) {
    return (
      <div className="w-full rounded-md border border-rule bg-card px-4 py-3 text-[13px] text-ink-3">
        {error ? (
          <button
            className="underline underline-offset-2"
            onClick={() => mutate()}
            type="button"
          >
            {t("loadFailed")}
          </button>
        ) : (
          <span>{t("loading")}</span>
        )}
      </div>
    );
  }

  const stateKey = Object.hasOwn(STATE_KEYS, data.state)
    ? STATE_KEYS[data.state as keyof typeof STATE_KEYS]
    : null;

  return (
    <section
      aria-label={t("label", { service: data.serviceName })}
      className="not-prose w-full overflow-hidden rounded-md border border-rule bg-card"
      data-testid="integration-action"
    >
      <header className="flex items-center gap-2.5 border-rule border-b px-4 py-3">
        <span className="text-ink-2">
          <IntegrationIcon provider={data.provider} size={16} />
        </span>
        <span className="min-w-0 font-medium text-[13px] text-ink [overflow-wrap:anywhere]">
          {data.serviceName}
          <span className="font-normal text-ink-3">
            {" · "}
            {formatToolName(data.toolName)}
          </span>
        </span>
      </header>
      <div className="px-4 py-3">
        <ActionArguments labels={data.targetLabels} values={data.arguments} />
      </div>
      <footer className="border-rule border-t px-4 py-3">
        {data.state === "pending" && !isReadonly ? (
          <div className="flex flex-wrap gap-2" key="pending">
            <Button
              disabled={decision !== null}
              onClick={() => decide("approve")}
              size="sm"
              type="button"
            >
              {t(decision === "approve" ? "approving" : "approve")}
            </Button>
            <Button
              disabled={decision !== null}
              onClick={() => decide("deny")}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("deny")}
            </Button>
          </div>
        ) : (
          <output
            className={cn(
              "block",
              "text-[13px]",
              data.state === "succeeded" && "text-success-ink",
              BAD_STATES.has(data.state) && "text-danger-ink",
              data.state !== "succeeded" &&
                !BAD_STATES.has(data.state) &&
                "text-ink-3"
            )}
            key="decided"
          >
            {t(stateKey ?? "waiting")}
          </output>
        )}
      </footer>
    </section>
  );
};
