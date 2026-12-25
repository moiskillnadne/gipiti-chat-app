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

type DeleteFileDialogProps = {
  name: string;
  onConfirm: () => void;
  onClose: () => void;
};

export function DeleteFileDialog({
  name,
  onConfirm,
  onClose,
}: DeleteFileDialogProps) {
  const t = useTranslations("projects.home");
  const tList = useTranslations("projects.redesign");

  return (
    <AlertDialog
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          onClose();
        }
      }}
      open
    >
      <AlertDialogContent className="w-[calc(100vw-2rem)] rounded-[20px] sm:rounded-[20px]">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("deleteFileTitle")}</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {t("deleteFileDescription", { name })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel className="mt-0 h-11">
            {tList("cancel")}
          </AlertDialogCancel>
          <AlertDialogAction className="h-11" onClick={onConfirm}>
            {tList("delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
