"use client";

import { Check, ChevronRight } from "lucide-react";
import type {
  ComponentPropsWithoutRef,
  KeyboardEvent,
  ReactNode,
} from "react";

import { cn } from "@/lib/utils";

type SheetCardProps = ComponentPropsWithoutRef<"div">;

const ARROW_STEPS: Readonly<Record<string, number>> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

/** Arrows move the focus between the rows of a choice; they choose nothing. */
const moveRadioFocus = (event: KeyboardEvent<HTMLDivElement>): void => {
  const step = ARROW_STEPS[event.key];
  if (!step) {
    return;
  }
  event.preventDefault();
  const radios = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')
  );
  const focusedIndex = radios.indexOf(document.activeElement as HTMLElement);
  radios[(focusedIndex + step + radios.length) % radios.length]?.focus();
};

/** A white group of rows, divided by inset lines. */
export function SheetCard({ className, role, ...rest }: SheetCardProps) {
  return (
    <div
      className={cn(
        "flex-none overflow-hidden rounded-lg bg-white",
        "[&>*+*]:relative [&>*+*]:before:absolute [&>*+*]:before:top-0 [&>*+*]:before:right-0 [&>*+*]:before:left-12 [&>*+*]:before:h-px [&>*+*]:before:bg-rule",
        className
      )}
      onKeyDown={role === "radiogroup" ? moveRadioFocus : undefined}
      role={role}
      {...rest}
    />
  );
}

type SheetRowProps = {
  label: string;
  icon?: ReactNode;
  hint?: string;
  value?: string;
  /** Replaces the chevron. */
  trailing?: ReactNode;
  /** Set on a row of a choice: the row is a radio, ticked when true. */
  isChecked?: boolean;
  /** Set on a row that is a switch. */
  isSwitchedOn?: boolean;
  /** The one radio of its group that Tab reaches. */
  isTabStop?: boolean;
  /** A row with it is a button, else plain text. */
  onClick?: () => void;
  /** The screen the row opens: the focus comes back to the row from it. */
  opensView?: string;
};

const getRowRole = (
  isChoice: boolean,
  isSwitch: boolean
): "radio" | "switch" | undefined => {
  if (isChoice) {
    return "radio";
  }
  return isSwitch ? "switch" : undefined;
};

export function SheetRow({
  label,
  icon,
  hint,
  value,
  trailing,
  isChecked,
  isSwitchedOn,
  isTabStop,
  onClick,
  opensView,
}: SheetRowProps) {
  const isChoice = isChecked !== undefined;
  const className = cn(
    "flex min-h-[54px] w-full items-center gap-3 px-3.5 text-left",
    hint && "py-2.5",
    isChecked && "bg-citrus-soft/55"
  );
  const content = (
    <>
      {icon ? (
        <span className="flex w-5 flex-none justify-center text-ink-2">
          {icon}
        </span>
      ) : null}
      {/* Beside a value the label (a short word or two) keeps its width. */}
      <span
        className={cn(
          "flex flex-auto flex-col gap-0.5",
          value ? "shrink-0" : "min-w-0"
        )}
      >
        <span className="break-words text-[16px] text-ink leading-[1.35]">
          {label}
        </span>
        {hint ? (
          <span className="text-[13px] text-ink-3 leading-[1.4]">{hint}</span>
        ) : null}
      </span>
      {value ? (
        <span className="min-w-0 max-w-[50%] truncate text-[15px] text-ink-3">
          {value}
        </span>
      ) : null}
      {trailing}
    </>
  );

  if (!onClick) {
    return <div className={className}>{content}</div>;
  }

  return (
    <button
      aria-checked={isChecked ?? isSwitchedOn}
      className={cn(
        className,
        "focus-visible:outline-offset-[-2px] [-webkit-tap-highlight-color:transparent]"
      )}
      data-picker-opens={opensView}
      onClick={onClick}
      role={getRowRole(isChoice, isSwitchedOn !== undefined)}
      tabIndex={isChoice && !isTabStop ? -1 : undefined}
      type="button"
    >
      {content}
      {isChoice ? (
        <Check
          aria-hidden="true"
          className={cn(
            "flex-none text-citrus-ink",
            isChecked ? "opacity-100" : "opacity-0"
          )}
          size={17}
          strokeWidth={2.2}
        />
      ) : null}
      {!(isChoice || trailing) ? (
        <ChevronRight
          aria-hidden="true"
          className="flex-none text-ink-3"
          size={17}
          strokeWidth={1.8}
        />
      ) : null}
    </button>
  );
}
