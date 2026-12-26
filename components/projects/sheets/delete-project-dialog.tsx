"use client";

import type { RefObject } from "react";
import type { ProjectDto } from "@/client/shared/api/types";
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

import { focusProject } from "../hooks/focus-project";

type DeleteProjectDialogProps = {
  project: ProjectDto;
  onConfirm: (project: ProjectDto) => void;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
};

export function DeleteProjectDialog({
  project,
  onConfirm,
  onClose,
  returnFocusRef,
}: DeleteProjectDialogProps) {
  const t = useTranslations("projects.redesign");

  return (
    <AlertDialog
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          onClose();
        }
      }}
      open
    >
      <AlertDialogContent
        className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-y-auto rounded-[20px] sm:rounded-[20px]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A deleted row took its button with it.
          if (returnFocusRef.current?.isConnected) {
            returnFocusRef.current.focus();
          } else {
            focusProject(project.id);
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t("deleteTitle")}</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {t("deleteDescription", { name: project.name })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel className="mt-0 h-11">
            {t("cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            className="h-11"
            onClick={() => onConfirm(project)}
          >
            {t("delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
