"use client";

import { type FormEvent, type RefObject, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";
import type { SwatchToken } from "@/lib/utils/swatch";

import { useCreateProject } from "../hooks/use-create-project";
import {
  getTemplateSwatch,
  type ProjectTemplateChoice,
} from "../model/templates";
import { ColorField } from "./color-field";
import { NameField } from "./name-field";
import { ResponsiveDialog } from "./responsive-dialog";
import { TemplateField } from "./template-field";

type CreateProjectDialogProps = {
  initialTemplate: ProjectTemplateChoice;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
};

export function CreateProjectDialog({
  initialTemplate,
  onClose,
  returnFocusRef,
}: CreateProjectDialogProps) {
  const t = useTranslations("projects.redesign");
  const formId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const { isCreating, create } = useCreateProject();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState(initialTemplate);
  // Until a colour is picked by hand, it follows the template.
  const [pickedSwatch, setPickedSwatch] = useState<SwatchToken | null>(null);
  const swatch = pickedSwatch ?? getTemplateSwatch(template);
  const trimmedName = name.trim();

  // Closing now would let a second project be started beside this one.
  const close = (): void => {
    if (!isCreating) {
      onClose();
    }
  };

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    if (trimmedName) {
      const instructions =
        template === "empty" ? "" : t(`templates.${template}.instructions`);
      create({ name: trimmedName, swatch, template, instructions });
    }
  };

  return (
    <ResponsiveDialog
      footer={
        <>
          <Button
            className="h-11 rounded-[14px]! max-md:hidden"
            disabled={isCreating}
            onClick={close}
            variant="ghost"
          >
            {t("cancel")}
          </Button>
          <Button
            className="h-[52px] rounded-[14px]! max-md:w-full md:h-11"
            disabled={!trimmedName || isCreating}
            form={formId}
            type="submit"
          >
            {t("createProject")}
          </Button>
        </>
      }
      initialFocusRef={nameRef}
      isLocked={isCreating}
      onClose={close}
      returnFocusRef={returnFocusRef}
      title={t("newProject")}
    >
      <form className="flex flex-col gap-5" id={formId} onSubmit={handleSubmit}>
        <NameField
          inputRef={nameRef}
          label={t("nameLabel")}
          onChange={setName}
          placeholder={t("namePlaceholder")}
          value={name}
        />
        <ColorField onChange={setPickedSwatch} value={swatch} />
        <TemplateField onChange={setTemplate} value={template} />
        {template === "empty" ? null : (
          <p className="-mt-2 text-[13px] text-ink-3">{t("bracketsHint")}</p>
        )}
      </form>
    </ResponsiveDialog>
  );
}
