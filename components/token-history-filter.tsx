"use client";

import { useId } from "react";

import type { TransactionSourceFilter } from "@/client/shared/api/swr-keys";
import { useTranslations } from "@/lib/i18n/translate";

type FilterOption = { value: TransactionSourceFilter; labelKey: string };

const FILTER_OPTIONS: FilterOption[] = [
  { value: null, labelKey: "all" },
  { value: "chat", labelKey: "chat" },
  { value: "api", labelKey: "api" },
];

type TokenHistoryFilterProps = {
  value: TransactionSourceFilter;
  onChange: (value: TransactionSourceFilter) => void;
};

/** «All / Chats / API» as a group of radio buttons (arrow keys move inside it). */
export function TokenHistoryFilter({
  value,
  onChange,
}: TokenHistoryFilterProps) {
  const t = useTranslations("auth.subscription.history.filter");
  const groupName = useId();

  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="sr-only">{t("label")}</legend>
      <div className="inline-flex gap-1 rounded-lg bg-muted p-1">
        {FILTER_OPTIONS.map((option) => {
          const isOn = option.value === value;

          return (
            <label
              className={`cursor-pointer rounded-md px-3 py-1 text-sm focus-within:ring-2 focus-within:ring-ring ${
                isOn
                  ? "bg-background font-medium shadow-sm"
                  : "text-muted-foreground"
              }`}
              key={option.labelKey}
            >
              <input
                checked={isOn}
                className="sr-only"
                name={groupName}
                onChange={() => onChange(option.value)}
                type="radio"
              />
              {t(option.labelKey)}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
