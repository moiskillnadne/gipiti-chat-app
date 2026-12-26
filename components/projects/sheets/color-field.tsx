"use client";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import {
  SWATCH_TOKENS,
  type SwatchToken,
  swatchTokenToClass,
} from "@/lib/utils/swatch";

import { FIELD_LABEL_CLASS } from "./name-field";

type ColorFieldProps = {
  value: SwatchToken;
  onChange: (value: SwatchToken) => void;
};

/** A radio group of the six colours; the chosen one has a ring, not only a hue. */
export function ColorField({ value, onChange }: ColorFieldProps) {
  const t = useTranslations("projects.redesign");

  return (
    <fieldset>
      <legend className={FIELD_LABEL_CLASS}>{t("colorLabel")}</legend>
      <div className="flex flex-wrap gap-1 min-[360px]:gap-2">
        {SWATCH_TOKENS.map((token) => (
          <label className="relative size-11 cursor-pointer" key={token}>
            <input
              aria-label={t(`colors.${token}`)}
              checked={value === token}
              className="peer absolute inset-0 cursor-pointer opacity-0"
              name="project-color"
              onChange={() => onChange(token)}
              type="radio"
              value={token}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[12px] border-2 border-transparent peer-checked:border-ink peer-focus-visible:outline-2 peer-focus-visible:outline-ring peer-focus-visible:outline-offset-2"
            />
            <span
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-1.5 rounded-[8px]",
                swatchTokenToClass(token)
              )}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
