import type { Ref } from "react";

const MAX_NAME_LENGTH = 128;

export const FIELD_LABEL_CLASS = "mb-2 block text-ink-2 text-sm";

export const FIELD_CLASS =
  "w-full rounded-[14px] border border-rule bg-card px-4 text-ink outline-none placeholder:text-ink-3 focus:border-ink";

type NameFieldProps = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  inputRef: Ref<HTMLInputElement>;
};

export function NameField({
  label,
  placeholder,
  value,
  onChange,
  inputRef,
}: NameFieldProps) {
  return (
    <label className="block">
      <span className={FIELD_LABEL_CLASS}>{label}</span>
      <input
        autoComplete="off"
        className={`ym-disable-keys ${FIELD_CLASS} h-[52px] text-base`}
        maxLength={MAX_NAME_LENGTH}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        ref={inputRef}
        type="text"
        value={value}
      />
    </label>
  );
}
