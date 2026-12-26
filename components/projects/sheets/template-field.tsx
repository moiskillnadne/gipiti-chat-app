"use client";

import { Check } from "lucide-react";

import { useTranslations } from "@/lib/i18n/translate";

import {
  type ProjectTemplateChoice,
  TEMPLATE_CHOICES,
} from "../model/templates";
import { FIELD_LABEL_CLASS } from "./name-field";

type TemplateFieldProps = {
  value: ProjectTemplateChoice;
  onChange: (value: ProjectTemplateChoice) => void;
};

/** What the new project's instructions start as. */
export function TemplateField({ value, onChange }: TemplateFieldProps) {
  const t = useTranslations("projects.redesign");

  return (
    <fieldset>
      <legend className={FIELD_LABEL_CLASS}>{t("instructionsLabel")}</legend>
      <div className="overflow-hidden rounded-[14px] border border-rule bg-card">
        {TEMPLATE_CHOICES.map((choice) => (
          <label
            className="has-focus-visible:-outline-offset-2 flex min-h-16 cursor-pointer items-center gap-3 border-rule border-b px-3.5 py-2.5 last:border-b-0 has-checked:bg-paper-2 has-focus-visible:outline-2 has-focus-visible:outline-ring"
            key={choice}
          >
            <input
              checked={value === choice}
              className="peer sr-only"
              name="project-template"
              onChange={() => onChange(choice)}
              type="radio"
              value={choice}
            />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium text-[15px] text-ink">
                {t(`templates.${choice}.name`)}
              </span>
              <span className="text-[13px] text-ink-3">
                {t(`templates.${choice}.preview`)}
              </span>
            </span>
            <Check
              aria-hidden="true"
              className="size-[18px] shrink-0 text-ink opacity-0 [label:has(:checked)_&]:opacity-100"
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
