"use client";

import { MessagesSquare } from "lucide-react";

import { SettingsRow } from "@/app/account/_components/settings-row";
import { useTranslations } from "@/lib/i18n/translate";

import { MemorySwitchRow } from "./memory-switch-row";
import { getMemoryHref } from "./model/scope";

type ChatSearchRowProps = {
  isOn: boolean;
  /** A project has no setting of its own: its row leads to the account's. */
  isProject: boolean;
  isPending: boolean;
  onChange: (isOn: boolean) => void;
};

/** "Search past chats", the one setting of the account. */
export function ChatSearchRow({
  isOn,
  isProject,
  isPending,
  onChange,
}: ChatSearchRowProps) {
  const t = useTranslations("memory");

  if (isProject) {
    return (
      <SettingsRow
        action={{ href: getMemoryHref(null) }}
        description={t(isOn ? "projectChatSearchOn" : "projectChatSearchOff")}
        icon={<MessagesSquare />}
        label={t("projectChatSearchLabel")}
      />
    );
  }

  return (
    <MemorySwitchRow
      hint={t(isOn ? "chatSearchOn" : "chatSearchOff")}
      icon={<MessagesSquare className="text-ink-2" />}
      isOn={isOn}
      isPending={isPending}
      label={t("chatSearchLabel")}
      onChange={onChange}
    />
  );
}
