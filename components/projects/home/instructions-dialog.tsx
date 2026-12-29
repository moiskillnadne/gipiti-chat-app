"use client";

import { type RefObject, useEffect, useId, useRef, useState } from "react";

import type { ProjectDto } from "@/client/shared/api/types";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";

import { FIELD_CLASS } from "../sheets/name-field";
import { ResponsiveDialog } from "../sheets/responsive-dialog";
import { useInstructionsDraft } from "./hooks/use-instructions-draft";
import { useSaveInstructions } from "./hooks/use-save-instructions";
import { InstructionChips } from "./instruction-chips";
import {
  appendInstructionLine,
  INSTRUCTIONS_COUNTER_FROM,
  INSTRUCTIONS_LIMIT,
} from "./model/instructions";

type InstructionsDialogProps = {
  project: ProjectDto;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
};

export function InstructionsDialog({
  project,
  onClose,
  returnFocusRef,
}: InstructionsDialogProps) {
  const t = useTranslations("projects.home");
  const tList = useTranslations("projects.redesign");
  const descriptionId = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const save = useSaveInstructions(project.id);
  const { text, isRestored, setText, discard } = useInstructionsDraft(
    project.id,
    project.instructions
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const isOpen = useRef(true);
  const isTooLong = text.length > INSTRUCTIONS_LIMIT;

  useEffect(() => {
    isOpen.current = true;

    return () => {
      isOpen.current = false;
    };
  }, []);

  const handleSave = async (): Promise<void> => {
    setIsSaving(true);
    setSaveError(null);
    const refusal = await save(text);
    if (refusal === null) {
      discard();
      toast({ type: "success", description: t("instructionsSaved") });
    }
    if (!isOpen.current) {
      if (refusal) {
        toast({ type: "error", description: refusal });
      }
      return;
    }
    setIsSaving(false);
    if (refusal === null) {
      onClose();
    } else {
      setSaveError(refusal);
    }
  };

  return (
    <ResponsiveDialog
      footer={
        <>
          <Button
            className="h-11 rounded-[14px]! max-md:hidden"
            onClick={() => {
              discard();
              onClose();
            }}
            type="button"
            variant="ghost"
          >
            {tList("cancel")}
          </Button>
          <Button
            className="h-[52px] rounded-[14px]! max-md:w-full md:h-11"
            disabled={isTooLong || isSaving}
            onClick={handleSave}
            type="button"
          >
            {t(isSaving ? "saving" : "saveInstructions")}
          </Button>
        </>
      }
      initialFocusRef={textRef}
      onClose={onClose}
      returnFocusRef={returnFocusRef}
      title={t("instructions")}
    >
      <div className="flex flex-col gap-3">
        <p className="text-ink-3 text-sm" id={descriptionId}>
          {t("instructionsDescription")}
        </p>
        {isRestored ? (
          <p className="flex flex-wrap items-center gap-x-3 text-ink-2 text-sm">
            {t("draftRestored")}
            <button
              className="min-h-11 underline underline-offset-4"
              onClick={discard}
              type="button"
            >
              {t("discardDraft")}
            </button>
          </p>
        ) : null}
        <textarea
          aria-describedby={descriptionId}
          aria-invalid={isTooLong}
          aria-label={t("instructions")}
          className={`ym-disable-keys ${FIELD_CLASS} min-h-[30dvh] resize-y py-3 text-base leading-relaxed`}
          onChange={(event) => setText(event.target.value)}
          placeholder={t("instructionsPlaceholder")}
          ref={textRef}
          value={text}
        />
        <output aria-live="polite" className="text-[13px]">
          {isTooLong ? (
            <span className="text-danger-ink">
              {t("tooLong", {
                limit: INSTRUCTIONS_LIMIT,
                count: text.length,
              })}
            </span>
          ) : null}
          {!isTooLong && text.length >= INSTRUCTIONS_COUNTER_FROM ? (
            <span className="text-ink-3">
              {t("counter", {
                count: text.length,
                limit: INSTRUCTIONS_LIMIT,
              })}
            </span>
          ) : null}
        </output>
        <InstructionChips
          onAdd={(line) => setText(appendInstructionLine(text, line))}
        />
        {saveError ? (
          <p className="text-danger-ink text-sm" role="alert">
            {saveError}
          </p>
        ) : null}
      </div>
    </ResponsiveDialog>
  );
}
