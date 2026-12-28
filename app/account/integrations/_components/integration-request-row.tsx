"use client";

import { Plus } from "lucide-react";
import { useId } from "react";

import { buildActionClass } from "@/app/account/_components/access-links";
import { Input } from "@/components/ui/input";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import { useIntegrationRequest } from "./use-integration-request";

const BUTTON_CLASS = "shrink-0 disabled:cursor-not-allowed disabled:opacity-50";

/** The last row of the services: the user writes which one is missing. */
export function IntegrationRequestRow() {
  const t = useTranslations("integrations.request");
  const inputId = useId();
  const {
    value,
    setValue,
    sentName,
    isPending,
    canSubmit,
    submit,
    startAnother,
    inputRef,
    againRef,
  } = useIntegrationRequest();

  return (
    <li
      className="flex flex-col gap-3 border-rule border-b p-4 last:border-b-0"
      data-testid="integration-request"
    >
      <div className="flex min-w-0 gap-3.5">
        <span className="flex w-[22px] shrink-0 justify-center pt-0.5 text-ink-2">
          <Plus aria-hidden size={20} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-base leading-[1.3]">{t("title")}</p>
          <p className="text-[13px] text-ink-3 leading-[1.4]">
            {t("description")}
          </p>
        </div>
      </div>
      {/* In line with the text above, past the icon. */}
      {/* The typed name: Webvisor must not record it. */}
      <div className="ym-hide-content flex min-w-0 flex-col pl-9">
        {/* Always here: a live region that appears with its text stays silent. */}
        <output
          className={cn(
            "block text-sm leading-[1.45] [overflow-wrap:anywhere]",
            sentName === null ? "sr-only" : "pb-2 text-success-ink"
          )}
        >
          {sentName === null ? "" : t("thanks", { name: sentName })}
        </output>
        {sentName === null ? (
          <form className="flex flex-col gap-2 sm:flex-row" onSubmit={submit}>
            <label className="sr-only" htmlFor={inputId}>
              {t("label")}
            </label>
            {/* 16px: a smaller field makes iOS zoom in. */}
            <Input
              autoComplete="off"
              className="ym-disable-keys h-11 min-w-0 rounded-[12px] text-base sm:flex-1"
              enterKeyHint="send"
              id={inputId}
              maxLength={120}
              name="serviceName"
              onChange={(event) => setValue(event.target.value)}
              placeholder={t("placeholder")}
              readOnly={isPending}
              ref={inputRef}
              type="text"
              value={value}
            />
            <button
              className={cn(
                buildActionClass(true),
                BUTTON_CLASS,
                "self-start sm:self-auto"
              )}
              disabled={!canSubmit}
              type="submit"
            >
              {isPending ? t("sending") : t("submit")}
            </button>
          </form>
        ) : (
          <button
            className={cn(buildActionClass(false), "self-start")}
            onClick={startAnother}
            ref={againRef}
            type="button"
          >
            {t("again")}
          </button>
        )}
      </div>
    </li>
  );
}
