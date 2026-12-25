"use client";

import { type RefObject, useRef, useState } from "react";

import { toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";

import { FIELD_CLASS } from "../sheets/name-field";
import { ResponsiveDialog } from "../sheets/responsive-dialog";
import { useAddChats } from "./hooks/use-add-chats";

type AddChatsDialogProps = {
  projectId: string;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
};

export function AddChatsDialog({
  projectId,
  onClose,
  returnFocusRef,
}: AddChatsDialogProps) {
  const t = useTranslations("projects.home");
  const searchRef = useRef<HTMLInputElement>(null);
  const picker = useAddChats(projectId);
  const [failure, setFailure] = useState<string | null>(null);
  const { chats, selected } = picker;

  const handleAdd = async (): Promise<void> => {
    setFailure(null);
    const { total, failed } = await picker.add();
    if (failed > 0) {
      setFailure(t("addFailed", { failed, total }));
      return;
    }
    toast({ type: "success", description: t("added", { count: total }) });
    onClose();
  };

  const renderChats = () => {
    if (!chats) {
      return (
        <p className="py-3 text-ink-3 text-sm">
          {t(picker.hasError ? "chatsLoadFailed" : "chatsLoading")}
        </p>
      );
    }
    if (chats.length === 0) {
      return (
        <p className="py-3 text-ink-3 text-sm">
          {t(picker.query.trim() ? "nothingFound" : "nothingToAdd")}
        </p>
      );
    }

    return (
      <ul>
        {chats.map((chat) => (
          <li className="border-rule border-b last:border-b-0" key={chat.id}>
            <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2">
              <input
                checked={selected.has(chat.id)}
                className="size-5 shrink-0 accent-ink"
                disabled={picker.isAdding}
                onChange={() => picker.toggle(chat)}
                type="checkbox"
              />
              <span className="min-w-0 truncate text-[15px] text-ink">
                {chat.title}
              </span>
            </label>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <ResponsiveDialog
      footer={
        <Button
          className="h-[52px] w-full rounded-[14px]! md:h-11 md:w-auto"
          disabled={selected.size === 0 || picker.isAdding}
          onClick={handleAdd}
          type="button"
        >
          {t(picker.isAdding ? "adding" : "addSelected")}
          {selected.size > 0 ? ` (${selected.size})` : ""}
        </Button>
      }
      initialFocusRef={searchRef}
      isLocked={picker.isAdding}
      onClose={() => {
        if (!picker.isAdding) {
          onClose();
        }
      }}
      returnFocusRef={returnFocusRef}
      title={t("addChats")}
    >
      <div className="flex min-h-[40dvh] flex-col gap-3">
        <p className="text-ink-3 text-sm">{t("addChatsHint")}</p>
        <input
          aria-label={t("chatSearchLabel")}
          className={`${FIELD_CLASS} h-11 text-base`}
          onChange={(event) => picker.setQuery(event.target.value)}
          placeholder={t("chatSearchLabel")}
          ref={searchRef}
          type="search"
          value={picker.query}
        />
        {renderChats()}
        {picker.isCut ? (
          <p className="text-[13px] text-ink-3">{t("addListCut")}</p>
        ) : null}
        {failure ? (
          <p className="text-danger-ink text-sm" role="alert">
            {failure}
          </p>
        ) : null}
      </div>
    </ResponsiveDialog>
  );
}
