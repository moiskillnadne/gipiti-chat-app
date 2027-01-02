"use client";

import { MessageSquare } from "lucide-react";

import { useTranslations } from "@/lib/i18n/translate";

import { MemorySwitchRow } from "./memory-switch-row";

type MemorySwitchProps = {
  isOn: boolean;
  isProject: boolean;
  isPending: boolean;
  onChange: (isOn: boolean) => void;
};

/** "Remember from chats" of one memory, with what that means right now. */
export function MemorySwitch({
  isOn,
  isProject,
  isPending,
  onChange,
}: MemorySwitchProps) {
  const t = useTranslations("memory");

  return (
    <MemorySwitchRow
      hint={
        isOn ? t(isProject ? "switchProject" : "switchAccount") : t("switchOff")
      }
      icon={<MessageSquare className="text-ink-2" />}
      isOn={isOn}
      isPending={isPending}
      label={t("switchLabel")}
      onChange={onChange}
    />
  );
}
