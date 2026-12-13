"use client";

import { type ComponentPropsWithoutRef, forwardRef } from "react";

import type { ChatModel } from "@/lib/ai/models";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import { ChevronDownIcon } from "../../icons";
import { ProviderLogoTile } from "./provider-logo-tile";

type TriggerProps = Omit<ComponentPropsWithoutRef<"button">, "children"> & {
  model: ChatModel | undefined;
  isOpen: boolean;
};

export const ModelSelectorTrigger = forwardRef<HTMLButtonElement, TriggerProps>(
  function ModelSelectorTrigger({ model, isOpen, className, ...rest }, ref) {
    const t = useTranslations("modelList");
    const name = model ? t(model.name) : t("trigger.open");

    return (
      <button
        aria-haspopup="dialog"
        {...rest}
        aria-expanded={isOpen}
        className={cn(
          "inline-flex max-w-full items-center gap-2 rounded-pill border py-1.5 pr-3 pl-2",
          "whitespace-nowrap text-[13px] text-ink leading-none",
          "transition-[background-color,border-color,box-shadow] duration-150 ease-out",
          isOpen
            ? "border-rule-strong bg-white shadow-sm"
            : "border-transparent bg-paper-2 hover:bg-paper-3",
          className
        )}
        data-testid="model-selector-trigger"
        ref={ref}
        type="button"
      >
        {model ? (
          <ProviderLogoTile model={model} name={name} size={18} />
        ) : (
          <span className="size-[18px] rounded-[5px] bg-paper-3" />
        )}
        <span className="min-w-0 truncate font-medium">{name}</span>
        <span
          className={cn(
            "inline-flex shrink-0 text-ink-3 transition-transform duration-200 ease-out",
            isOpen && "rotate-180"
          )}
        >
          <ChevronDownIcon size={11} />
        </span>
      </button>
    );
  }
);
