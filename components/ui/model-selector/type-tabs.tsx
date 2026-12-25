"use client";

import { SlidingSegments } from "@/components/ui/sliding-segments";
import { useTranslations } from "@/lib/i18n/translate";
import type { ModelKind } from "@/lib/model-picker/picker-rows";

const KINDS: readonly ModelKind[] = ["text", "image", "video"];

type TypeTabsProps = {
  tab: ModelKind;
  onChange: (tab: ModelKind) => void;
  isPhone: boolean;
  className?: string;
};

export function TypeTabs({ tab, onChange, isPhone, className }: TypeTabsProps) {
  const t = useTranslations("modelList.picker");

  return (
    <SlidingSegments
      ariaLabel={t("tabsLabel")}
      className={className}
      isPhone={isPhone}
      onChange={onChange}
      segments={KINDS.map((kind) => ({ value: kind, label: t(`tabs.${kind}`) }))}
      semantics="tabs"
      value={tab}
    />
  );
}
