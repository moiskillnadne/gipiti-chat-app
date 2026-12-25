"use client";

import {
  Camera,
  FileText,
  Folder,
  Globe,
  Image,
  Paperclip,
} from "lucide-react";

import { SheetCard, SheetRow } from "@/components/ui/bottom-sheet/sheet-card";
import { SwitchTrack } from "@/components/ui/switch-track";
import { useProject } from "@/contexts/project-context";
import { useWebSearch } from "@/contexts/web-search-context";
import {
  buildAllAttachAccept,
  CAMERA_ACCEPT,
  PHOTO_ACCEPT,
} from "@/lib/attachments/attachment-accept";
import { useTranslations } from "@/lib/i18n/translate";
import { MenuRow } from "./menu-row";
import { ProjectSwatch } from "./project-swatch";
import type { AttachPickOptions } from "./use-composer-files";

export type AddMenuCapabilities = {
  canAttachFiles: boolean;
  isPdfSupported: boolean;
  hasSearchToggle: boolean;
  /** An answer is running: files wait for the next message. */
  isAttachDisabled: boolean;
};

type AddMenuRootProps = AddMenuCapabilities & {
  isPhone: boolean;
  onAttachPick: (accept: string, options?: AttachPickOptions) => void;
  onOpenProjects: () => void;
  /** A file picker was opened: the menu has done its job. */
  onPicked: () => void;
};

const TILE_CLASS =
  "flex flex-1 flex-col items-center gap-2 rounded-lg bg-white py-4 text-[14px] text-ink [-webkit-tap-highlight-color:transparent] disabled:opacity-50";

/** The first level of «+»: files, the project and web search. */
export function AddMenuRoot({
  isPhone,
  canAttachFiles,
  isPdfSupported,
  hasSearchToggle,
  isAttachDisabled,
  onAttachPick,
  onOpenProjects,
  onPicked,
}: AddMenuRootProps) {
  const tInput = useTranslations("chat.input");
  const tMenu = useTranslations("chat.input.addMenu");
  const { currentProjectId, projects } = useProject();
  const { isWebSearchEnabled, toggleWebSearch } = useWebSearch();
  const project = projects.find((entry) => entry.id === currentProjectId);
  const projectValue = project?.name ?? tMenu("none");
  const pdfHint = isPdfSupported
    ? undefined
    : tInput("attachDocumentNoPdfDesc");

  const pick = (accept: string, options?: AttachPickOptions): void => {
    onAttachPick(accept, options);
    onPicked();
  };

  if (!isPhone) {
    return (
      <>
        {canAttachFiles ? (
          <div className="mb-1 border-rule border-b pb-1">
            <MenuRow
              disabled={isAttachDisabled}
              hint={pdfHint}
              icon={<Paperclip size={17} strokeWidth={1.6} />}
              label={tMenu("fileOrPhoto")}
              onClick={() => pick(buildAllAttachAccept(isPdfSupported))}
            />
          </div>
        ) : null}
        <MenuRow
          data-picker-opens="projects"
          hasChevron
          icon={<Folder size={17} strokeWidth={1.6} />}
          label={tMenu("project")}
          onClick={onOpenProjects}
          value={projectValue}
        />
        {hasSearchToggle ? (
          <MenuRow
            aria-checked={isWebSearchEnabled}
            hint={tMenu("searchHint")}
            icon={<Globe size={17} strokeWidth={1.6} />}
            label={tMenu("search")}
            onClick={toggleWebSearch}
            role="switch"
            trailing={<SwitchTrack isOn={isWebSearchEnabled} />}
          />
        ) : null}
      </>
    );
  }

  const tiles = [
    {
      label: tMenu("camera"),
      Icon: Camera,
      run: () => pick(CAMERA_ACCEPT, { isCamera: true }),
    },
    { label: tMenu("photo"), Icon: Image, run: () => pick(PHOTO_ACCEPT) },
    {
      label: tMenu("files"),
      Icon: FileText,
      run: () => pick(buildAllAttachAccept(isPdfSupported)),
    },
  ];

  return (
    <div className="flex flex-col gap-2.5">
      {canAttachFiles ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-2">
            {tiles.map(({ label, Icon, run }) => (
              <button
                className={TILE_CLASS}
                disabled={isAttachDisabled}
                key={label}
                onClick={run}
                type="button"
              >
                <Icon aria-hidden="true" size={21} strokeWidth={1.6} />
                {label}
              </button>
            ))}
          </div>
          {pdfHint ? (
            <p className="px-3.5 text-[13px] text-ink-3">{pdfHint}</p>
          ) : null}
        </div>
      ) : null}
      <SheetCard>
        <SheetRow
          icon={
            project ? (
              <ProjectSwatch className="size-[18px]" project={project} />
            ) : (
              <Folder size={20} strokeWidth={1.6} />
            )
          }
          label={tMenu(project ? "changeProject" : "addToProject")}
          onClick={onOpenProjects}
          opensView="projects"
          value={projectValue}
        />
      </SheetCard>
      {hasSearchToggle ? (
        <SheetCard>
          <SheetRow
            hint={tMenu("searchHint")}
            icon={<Globe size={20} strokeWidth={1.6} />}
            isSwitchedOn={isWebSearchEnabled}
            label={tMenu("search")}
            onClick={toggleWebSearch}
            trailing={<SwitchTrack isOn={isWebSearchEnabled} />}
          />
        </SheetCard>
      ) : null}
    </div>
  );
}
