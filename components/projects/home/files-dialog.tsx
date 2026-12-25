"use client";

import { Paperclip } from "lucide-react";
import type { RefObject } from "react";

import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";

import { ResponsiveDialog } from "../sheets/responsive-dialog";
import { CapacityBar } from "./capacity-bar";
import { FileRows } from "./file-rows";
import type { ProjectFileList } from "./hooks/use-project-file-list";
import type { PendingUpload } from "./hooks/use-project-uploads";

type FilesDialogProps = {
  fileList: ProjectFileList;
  pending: PendingUpload[];
  onPick: () => void;
  onDelete: (fileId: string, button: HTMLElement) => void;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
};

export function FilesDialog({
  fileList,
  pending,
  onPick,
  onDelete,
  onClose,
  returnFocusRef,
}: FilesDialogProps) {
  const t = useTranslations("projects.home");
  const isEmpty = fileList.files.length === 0 && pending.length === 0;

  return (
    <ResponsiveDialog
      footer={
        <Button
          className="h-[52px] w-full gap-2 rounded-[14px]! md:h-11 md:w-auto"
          onClick={onPick}
          type="button"
        >
          <Paperclip aria-hidden="true" className="size-4" />
          {t("addFiles")}
        </Button>
      }
      onClose={onClose}
      returnFocusRef={returnFocusRef}
      title={t("files")}
    >
      <div className="flex flex-col gap-3">
        <CapacityBar files={fileList.files} />
        {isEmpty ? (
          <p className="py-4 text-center text-ink-3 text-sm">
            {t("filesEmpty")}
          </p>
        ) : (
          <FileRows
            // The phone's sheet has the badges' own colour.
            badgeClassName="max-md:bg-card"
            fileList={fileList}
            onDelete={onDelete}
            pending={pending}
          />
        )}
        <p className="text-[13px] text-ink-3">{t("filesNote")}</p>
      </div>
    </ResponsiveDialog>
  );
}
