"use client";

import { type FormEvent, type RefObject, useEffect, useRef } from "react";

import type { MemoryFactDto, ProjectDto } from "@/client/shared/api/types";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { SheetHeader } from "@/components/ui/bottom-sheet/sheet-header";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";

import { FactEditorFields } from "./fact-editor-fields";
import { useFactDraft } from "./hooks/use-fact-draft";
import type { FactChange, SaveResult } from "./hooks/use-memory-actions";
import type { MemoryProjectId } from "./model/scope";

export type FactEditorProps = {
  fact: MemoryFactDto;
  projectId: MemoryProjectId;
  projects: ProjectDto[];
  now: Date;
  isGone: boolean;
  onSave: (change: FactChange) => Promise<SaveResult>;
  onSaved: (result: SaveResult) => void;
  onCancel: () => void;
  onForget: (isByKeyboard: boolean) => void;
};

const submitWith =
  (save: () => Promise<void>) =>
  (event: FormEvent): void => {
    event.preventDefault();
    save();
  };

/** The card that takes the place of the row from 768px. */
export function InlineFactEditor(props: FactEditorProps) {
  const t = useTranslations("memory");
  const draft = useFactDraft(props);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const field = textRef.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: Escape cancels from any field of the form
    <form
      // ym-hide-content: Webvisor must not record the fact
      className="ym-hide-content m-2 flex flex-col gap-4 rounded-[12px] border border-rule-strong bg-card p-3 shadow-[0_4px_16px_-8px_rgba(20,22,26,0.08)]"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          props.onCancel();
        }
      }}
      onSubmit={submitWith(draft.save)}
    >
      <FactEditorFields {...props} draft={draft} textRef={textRef} />
      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          className="h-10 rounded-[12px]! [@media(pointer:coarse)]:h-11"
          disabled={!draft.canSave}
          type="submit"
        >
          {t("save")}
        </Button>
        <Button
          className="h-10 rounded-[12px]! [@media(pointer:coarse)]:h-11"
          onClick={props.onCancel}
          type="button"
          variant="outline"
        >
          {t("cancel")}
        </Button>
        <span className="flex-1" />
        {props.isGone ? null : (
          <Button
            className="h-10 rounded-[12px]! text-danger-ink hover:text-danger-ink [@media(pointer:coarse)]:h-11"
            onClick={(event) => props.onForget(event.detail === 0)}
            type="button"
            variant="ghost"
          >
            {t("forget")}
          </Button>
        )}
      </div>
    </form>
  );
}

/** The phone's editor. */
export function SheetFactEditor({
  returnFocusRef,
  ...props
}: FactEditorProps & { returnFocusRef: RefObject<HTMLElement | null> }) {
  const t = useTranslations("memory");
  const draft = useFactDraft(props);

  return (
    <BottomSheet
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          props.onCancel();
        }
      }}
      title={t("editTitle")}
      triggerRef={returnFocusRef}
    >
      {/* ym-hide-content: Webvisor must not record the fact */}
      <form
        className="ym-hide-content flex max-h-[var(--sheet-max-height)] flex-col"
        onSubmit={submitWith(draft.save)}
      >
        <SheetHeader
          buttonLabel={t("close")}
          isDeeper={false}
          onButtonClick={props.onCancel}
          title={t("editTitle")}
        />
        <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto px-4 pb-4">
          <FactEditorFields {...props} draft={draft} />
        </div>
        <div className="flex gap-2.5 px-4 pt-2 pb-[var(--sheet-bottom-space)]">
          {props.isGone ? null : (
            <Button
              className="h-12 flex-1 rounded-[14px]!"
              onClick={(event) => props.onForget(event.detail === 0)}
              type="button"
              variant="outline"
            >
              {t("forget")}
            </Button>
          )}
          <Button
            className="h-12 flex-1 rounded-[14px]!"
            disabled={!draft.canSave}
            type="submit"
          >
            {t("save")}
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
}
