"use client";

import {
  type FormEvent,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { ProjectDto } from "@/client/shared/api/types";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";
import { resolveSwatchToken } from "@/lib/utils/swatch";

import type { ProjectDetails, SaveOutcome } from "../hooks/use-project-actions";
import { ColorField } from "./color-field";
import { FIELD_CLASS, FIELD_LABEL_CLASS, NameField } from "./name-field";
import { ResponsiveDialog } from "./responsive-dialog";

const MAX_DESCRIPTION_LENGTH = 280;

type EditProjectDialogProps = {
  project: ProjectDto;
  onSave: (
    project: ProjectDto,
    details: ProjectDetails
  ) => Promise<SaveOutcome>;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
};

/** "Название и цвет": the name, the description and the colour. */
export function EditProjectDialog({
  project,
  onSave,
  onClose,
  returnFocusRef,
}: EditProjectDialogProps) {
  const t = useTranslations("projects.redesign");
  const formId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [swatch, setSwatch] = useState(
    resolveSwatchToken(project.swatch, project.id)
  );
  const trimmedName = name.trim();
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const isOpen = useRef(true);

  useEffect(() => {
    isOpen.current = true;

    return () => {
      isOpen.current = false;
    };
  }, []);

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!trimmedName || isSaving) {
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    const refusal = await onSave(project, {
      name: trimmedName,
      description: description.trim() || null,
      swatch,
    });
    if (!isOpen.current) {
      // Closed while waiting: the refusal still has to reach the user.
      if (refusal) {
        toast({ type: "error", description: refusal });
      }

      return;
    }
    setIsSaving(false);
    if (refusal) {
      setSaveError(refusal);
    } else {
      onClose();
    }
  };

  return (
    <ResponsiveDialog
      footer={
        <>
          <Button
            className="h-11 rounded-[14px]! max-md:hidden"
            onClick={onClose}
            variant="ghost"
          >
            {t("cancel")}
          </Button>
          <Button
            className="h-[52px] rounded-[14px]! max-md:w-full md:h-11"
            disabled={!trimmedName || isSaving}
            form={formId}
            type="submit"
          >
            {t("save")}
          </Button>
        </>
      }
      initialFocusRef={nameRef}
      onClose={onClose}
      returnFocusRef={returnFocusRef}
      title={t("rename")}
    >
      <form className="flex flex-col gap-5" id={formId} onSubmit={handleSubmit}>
        <NameField
          inputRef={nameRef}
          label={t("nameLabel")}
          onChange={setName}
          placeholder={t("namePlaceholder")}
          value={name}
        />
        <label className="block">
          <span className={FIELD_LABEL_CLASS}>{t("descriptionLabel")}</span>
          <textarea
            className={`ym-disable-keys ${FIELD_CLASS} resize-none py-3 text-base`}
            maxLength={MAX_DESCRIPTION_LENGTH}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t("descriptionPlaceholder")}
            rows={3}
            value={description}
          />
        </label>
        <ColorField onChange={setSwatch} value={swatch} />
        {saveError ? (
          <p className="text-danger-ink text-sm" role="alert">
            {saveError}
          </p>
        ) : null}
      </form>
    </ResponsiveDialog>
  );
}
