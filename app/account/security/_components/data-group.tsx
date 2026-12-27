"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { type MouseEvent, useState } from "react";

import { useDeleteAllChats } from "@/components/use-delete-all-chats";
import { useTranslations } from "@/lib/i18n/translate";
import { ConfirmDialog } from "../../_components/confirm-dialog";
import { NamedGroup } from "../../_components/named-group";
import { SettingsRow } from "../../_components/settings-row";
import { useReturnFocus } from "./use-return-focus";

export function DataGroup() {
  const t = useTranslations("account.security.data");
  const tSidebar = useTranslations("chat.sidebar");
  const router = useRouter();
  const deleteAllChats = useDeleteAllChats();
  const returnFocus = useReturnFocus();
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);

  const open = (event: MouseEvent<HTMLButtonElement>): void => {
    returnFocus.remember(event.currentTarget);
    setIsOpen(true);
  };

  const handleConfirm = async (): Promise<void> => {
    setIsPending(true);
    // The hook reports both outcomes with a toast.
    const areChatsDeleted = await deleteAllChats();
    setIsPending(false);

    if (areChatsDeleted) {
      setIsOpen(false);
      router.refresh();
    }
  };

  return (
    <>
      <NamedGroup note={t("note")} title={t("heading")}>
        <SettingsRow
          action={{ onClick: open }}
          hasChevron={false}
          icon={<Trash2 />}
          isDanger
          label={tSidebar("deleteAllChats")}
        />
      </NamedGroup>
      <ConfirmDialog
        actionLabel={tSidebar("deleteAllButton")}
        description={tSidebar("deleteAllDialogDescription")}
        isDanger
        isOpen={isOpen}
        isPending={isPending}
        onCloseAutoFocus={returnFocus.restore}
        onConfirm={handleConfirm}
        onOpenChange={setIsOpen}
        title={tSidebar("deleteAllDialogTitle")}
      />
    </>
  );
}
