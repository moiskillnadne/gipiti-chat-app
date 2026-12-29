import { CheckIcon } from "lucide-react";

import { cn } from "@/lib/utils";

type ChoiceMarkProps = {
  isMultiple: boolean;
  isChecked: boolean;
};

/** The drawn radio or checkbox; the real input is its hidden `peer`. */
export const ChoiceMark = ({ isMultiple, isChecked }: ChoiceMarkProps) => (
  <span
    aria-hidden="true"
    className={cn(
      "grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] border-rule-strong bg-card peer-focus-visible:outline-2 peer-focus-visible:outline-ring peer-focus-visible:outline-offset-2",
      isMultiple && "rounded-md",
      isChecked && "border-ink",
      isChecked && isMultiple && "bg-ink text-citrus"
    )}
  >
    {isChecked &&
      (isMultiple ? (
        <CheckIcon className="size-3.5" strokeWidth={3} />
      ) : (
        <span className="size-2.5 rounded-full bg-ink" />
      ))}
  </span>
);

/** A row of the answers; a hairline parts it from an unchosen neighbour. */
export const CHOICE_ROW_CLASS =
  "relative flex min-h-11 items-start gap-3 rounded-xl px-3 py-[11px] before:absolute not-first:before:top-0 not-first:before:right-3 not-first:before:left-11 not-first:before:h-px not-first:before:bg-rule data-[selected=true]:bg-paper-2 data-[selected=true]:before:opacity-0 [[data-selected=true]+&]:before:opacity-0";
