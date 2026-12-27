"use client";

import { MessageSquare } from "lucide-react";
import { useId } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

type MemorySwitchProps = {
  isOn: boolean;
  isProject: boolean;
  /** A change is on its way: presses are ignored, the focus stays. */
  isPending: boolean;
  onChange: (isOn: boolean) => void;
};

/** "Remember from chats" of one memory, with what that means right now. */
export function MemorySwitch({
  isOn,
  isProject,
  isPending,
  onChange,
}: MemorySwitchProps) {
  const t = useTranslations("memory");
  const labelId = useId();
  const hintId = useId();
  const hint = isOn
    ? t(isProject ? "switchProject" : "switchAccount")
    : t("switchOff");

  return (
    <li className="group/row flex items-center gap-3.5 pl-4">
      <span aria-hidden className="flex w-[22px] shrink-0 justify-center">
        <MessageSquare className="size-5 text-ink-2" />
      </span>
      <div className="flex min-h-14 min-w-0 flex-1 items-center gap-3 border-rule border-b py-2.5 pr-4 group-last/row:border-b-0">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-base text-ink leading-[1.3]" id={labelId}>
            {t("switchLabel")}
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
          className="-my-2 flex h-11 w-12 shrink-0 items-center rounded-full focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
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
