"use client";

import { type ReactNode, useId } from "react";

import { cn } from "@/lib/utils";

export type MemorySwitchRowProps = {
  icon: ReactNode;
  label: string;
  /** What the switch means right now. */
  hint: string;
  isOn: boolean;
  /** A change is on its way: presses are ignored, the focus stays. */
  isPending: boolean;
  /** Nothing can be changed: the switch is dimmed and does not take a press. */
  isDisabled?: boolean;
  onChange: (isOn: boolean) => void;
};

/** A row of the memory's card with a switch. */
export function MemorySwitchRow({
  icon,
  label,
  hint,
  isOn,
  isPending,
  isDisabled = false,
  onChange,
}: MemorySwitchRowProps) {
  const labelId = useId();
  const hintId = useId();

  return (
    <li className="group/row flex items-center gap-3.5 pl-4">
      <span
        aria-hidden
        className="flex w-[22px] shrink-0 justify-center [&_svg]:size-5"
      >
        {icon}
      </span>
      <div className="flex min-h-14 min-w-0 flex-1 items-center gap-3 border-rule border-b py-2.5 pr-4 group-last/row:border-b-0">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-base text-ink leading-[1.3]" id={labelId}>
            {label}
          </span>
          <span className="text-[13px] text-ink-3 leading-[1.4]" id={hintId}>
            {hint}
          </span>
        </div>
        {/* The button is larger than the track it draws, for a finger. */}
        <button
          aria-checked={isOn}
          aria-describedby={hintId}
          aria-disabled={isPending}
          aria-labelledby={labelId}
          className="-my-2 flex h-11 w-12 shrink-0 items-center rounded-full focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:opacity-50"
          disabled={isDisabled}
          onClick={() => {
            if (!isPending) {
              onChange(!isOn);
            }
          }}
          role="switch"
          type="button"
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex h-7 w-12 items-center rounded-full p-[3px] motion-safe:transition-colors",
              isOn ? "bg-ink" : "bg-rule-strong"
            )}
          >
            <span
              className={cn(
                "size-[22px] rounded-full motion-safe:transition-transform",
                isOn ? "translate-x-5 bg-citrus" : "bg-white"
              )}
            />
          </span>
        </button>
      </div>
    </li>
  );
}
