import { toPlainText } from "@/components/integrations/to-plain-text";
import type { AskUserQuestion } from "@/lib/chat/ask-user";
import { cn } from "@/lib/utils";

import { CHOICE_ROW_CLASS, ChoiceMark } from "./choice-mark";

type QuestionOptionProps = {
  option: AskUserQuestion["options"][number];
  /** The number key that chooses it. */
  number: number;
  name: string;
  isMultiple: boolean;
  isChecked: boolean;
  onToggle: () => void;
};

export const QuestionOption = ({
  option,
  number,
  name,
  isMultiple,
  isChecked,
  onToggle,
}: QuestionOptionProps) => (
  <label
    className={cn(CHOICE_ROW_CLASS, "cursor-pointer")}
    data-selected={isChecked}
    data-testid="question-option"
  >
    <input
      checked={isChecked}
      className="peer sr-only"
      name={name}
      onChange={onToggle}
      type={isMultiple ? "checkbox" : "radio"}
    />
    <ChoiceMark isChecked={isChecked} isMultiple={isMultiple} />
    <span className="min-w-0 flex-1">
      <span className="block text-[15px] text-ink leading-snug">
        {toPlainText(option.label)}
      </span>
      {option.description && (
        <span className="mt-0.5 block text-[13px] text-ink-3 leading-snug">
          {toPlainText(option.description)}
        </span>
      )}
    </span>
    <span
      aria-hidden="true"
      className="grid h-5 min-w-5 place-items-center rounded-[5px] border border-rule bg-card font-sans text-ink-3 text-xs max-md:hidden [@media(hover:none)]:hidden"
    >
      {number}
    </span>
  </label>
);
