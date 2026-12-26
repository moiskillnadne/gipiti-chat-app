"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useTranslations } from "@/lib/i18n/translate";

type DeleteChatDialogProps = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onConfirm: () => void;
  /** The chat is in a project that has a memory: its facts stay. */
  keepsFacts?: boolean;
};

/** "Delete this chat?", for the history and the project page. */
export function DeleteChatDialog({
  isOpen,
  onOpenChange,
  onConfirm,
  keepsFacts = false,
}: DeleteChatDialogProps) {
  const t = useTranslations("chat.sidebar");
  const tCommon = useTranslations("common.buttons");
  const tMemory = useTranslations("memory");

  return (
    <AlertDialog onOpenChange={onOpenChange} open={isOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("deleteChatDialogTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("deleteChatDialogDescription")}
            {keepsFacts ? ` ${tMemory("factsKept")}` : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            {tCommon("continue")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
