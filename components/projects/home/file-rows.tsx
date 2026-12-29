"use client";

import { Loader2, X } from "lucide-react";

import { useBlobReadUrl } from "@/contexts/blob-read-context";
import {
  formatFileSize,
  getFileExtensionBadge,
} from "@/lib/attachments/attachment-display";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import type { ProjectFileList } from "./hooks/use-project-file-list";
import type { PendingUpload } from "./hooks/use-project-uploads";
import { getFileTextState } from "./model/file-text";

const BADGE_CLASS =
  "flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-paper-2 font-mono text-[11px] text-ink-2";

type FileRowsProps = {
  fileList: ProjectFileList;
  pending: PendingUpload[];
  /** Rows beyond this are not drawn. */
  limit?: number;
  badgeClassName?: string;
  /** With it every row can be deleted. */
  onDelete?: (fileId: string, button: HTMLElement) => void;
};

/** The files with their type, size and what is known of their text. */
export function FileRows({
  fileList,
  pending,
  limit,
  badgeClassName,
  onDelete,
}: FileRowsProps) {
  const t = useTranslations("projects.home");
  const toReadUrl = useBlobReadUrl();
  const { files, now, addedAt } = fileList;
  const badgeClass = cn(BADGE_CLASS, badgeClassName);

  return (
    <ul className="flex flex-col">
      {pending.map((entry) => (
        <li className="flex items-center gap-3 py-2" key={entry.id}>
          <span className={badgeClass}>
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-ink text-sm">
              {entry.name}
            </span>
            <span className="text-[13px] text-ink-3">{t("uploading")}</span>
          </span>
        </li>
      ))}
      {files.slice(0, limit).map((file) => (
        <li
          className="flex items-center gap-3 border-rule border-b py-2 last:border-b-0"
          data-testid="project-file"
          key={file.id}
        >
          <span aria-hidden="true" className={badgeClass}>
            {getFileExtensionBadge(file.name) ?? "?"}
          </span>
          <span className="min-w-0 flex-1">
            <a
              className="block truncate text-ink text-sm hover:underline"
              href={toReadUrl(file.url)}
              rel="noopener noreferrer"
              target="_blank"
            >
              {file.name}
            </a>
            <span className="block text-[13px] text-ink-3">
              {formatFileSize(file.sizeBytes)} ·{" "}
              {t(
                `fileStatus.${getFileTextState(file, now, addedAt.get(file.id))}`
              )}
            </span>
          </span>
          {onDelete ? (
            <button
              className="relative flex size-11 shrink-0 items-center justify-center rounded-[12px] text-ink-2 hover:bg-paper-2 hover:text-ink"
              onClick={(event) => onDelete(file.id, event.currentTarget)}
              type="button"
            >
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">
                {t("deleteFile", { name: file.name })}
              </span>
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
