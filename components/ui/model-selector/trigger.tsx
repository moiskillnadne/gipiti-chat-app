"use client";

import { type ComponentPropsWithoutRef, forwardRef } from "react";

import type { ChatModel } from "@/lib/ai/models";
import { useTranslations } from "@/lib/i18n/translate";
import type { ModelButtonDetail } from "@/lib/model-picker/model-settings";
import { cn } from "@/lib/utils";

import { ProviderLogoTile } from "./provider-logo-tile";
import { SwapLabel } from "@/components/ui/swap-label";
import { TriggerDetail, useDetailText } from "./trigger-detail";

type TriggerProps = Omit<ComponentPropsWithoutRef<"button">, "children"> & {
  model: ChatModel | undefined;
  isOpen: boolean;
  /** The level or format shown after the name. */
  detail: ModelButtonDetail;
};

export const ModelSelectorTrigger = forwardRef<HTMLButtonElement, TriggerProps>(
  function ModelSelectorTrigger(
    { model, isOpen, detail, className, ...rest },
    ref
  ) {
    const t = useTranslations("modelList");
    const name = model ? t(model.name) : t("trigger.open");
    const detailText = useDetailText(detail);

    // The level and format in words: the bars say nothing to a screen reader.
    let accessibleName = t("trigger.modelLabel", { name });
    if (detail?.kind === "level" && detailText) {
      accessibleName = t("trigger.levelLabel", {
        name,
        level: detailText.toLowerCase(),
      });
    } else if (detail?.kind === "media" && detailText) {
      accessibleName = t("trigger.mediaLabel", { name, values: detailText });
    }

    return (
      <button
        aria-haspopup="dialog"
        {...rest}
        aria-expanded={isOpen}
        aria-label={accessibleName}
        className={cn(
          "inline-flex h-9 min-w-0 items-center gap-2 rounded-pill px-3 max-md:h-11 max-md:px-3.5 [@media(hover:none)]:h-11",
          "whitespace-nowrap text-[14px] text-ink leading-none max-md:text-[15px]",
          "transition-[background-color,transform] duration-150 ease-canon active:scale-[0.96]",
          isOpen ? "bg-paper-3" : "bg-paper-2 hover:bg-paper-3",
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
        <SwapLabel
          className="min-w-0"
          isTruncated
          labelClassName="font-medium"
          swapKey={name}
        >
          {name}
        </SwapLabel>
        {detail && detailText ? (
          <TriggerDetail detail={detail} text={detailText} />
        ) : null}
      </button>
    );
  }
);
