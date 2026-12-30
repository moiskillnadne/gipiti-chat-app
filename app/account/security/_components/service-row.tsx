"use client";

import {
  VkIdIcon,
  YandexIcon,
} from "@/components/auth/external-provider-icons";
import { buildExternalSignInStartPath } from "@/lib/auth/external-sign-in-paths";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { buildActionClass } from "../../_components/access-links";
import type { ServiceRowView } from "../_lib/sign-in-methods";
import { CONTROL_ATTRIBUTE } from "./control-ref";
import { MethodRow } from "./method-row";

const BUTTON_CLASS = cn(
  buildActionClass(false),
  "shrink-0 aria-disabled:cursor-not-allowed aria-disabled:border-rule aria-disabled:bg-paper-2 aria-disabled:text-ink-3"
);

export function ServiceRow({
  service,
  noteId,
  onDisconnect,
}: {
  service: ServiceRowView;
  /** The group's note, which says why the last way in stays. */
  noteId: string;
  onDisconnect: () => void;
}) {
  const t = useTranslations("account.security.methods");
  const tServices = useTranslations("auth.external.services");
  const { provider, isConnected, isLastMethod, email } = service;
  const name = tServices(provider);
  const detail = isLastMethod ? t("onlyMethod") : email;

  return (
    <MethodRow
      description={
        isConnected ? (
          <span className="flex flex-col lg:flex-row lg:gap-2">
            <span className="text-success-ink">{t("connected")}</span>
            {detail && <span>{detail}</span>}
          </span>
        ) : (
          t("notConnected")
        )
      }
      icon={provider === "yandex" ? <YandexIcon /> : <VkIdIcon />}
      label={name}
    >
      {isConnected ? (
        <button
          aria-describedby={isLastMethod ? noteId : undefined}
          aria-disabled={isLastMethod || undefined}
          aria-label={`${t("disconnect")}: ${name}`}
          className={BUTTON_CLASS}
          onClick={isLastMethod ? undefined : onDisconnect}
          type="button"
          {...{ [CONTROL_ATTRIBUTE]: provider }}
        >
          {t("disconnect")}
        </button>
      ) : (
        // A plain link: the route redirects to the service, so it is never
        // prefetched or fetched.
        <a
          aria-label={`${t("connect")}: ${name}`}
          className={BUTTON_CLASS}
          href={buildExternalSignInStartPath(provider, { purpose: "link" })}
          {...{ [CONTROL_ATTRIBUTE]: provider }}
        >
          {t("connect")}
        </a>
      )}
    </MethodRow>
  );
}
