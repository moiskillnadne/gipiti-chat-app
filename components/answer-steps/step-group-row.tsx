"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import type { StepChats } from "@/lib/messages/answer-steps/assign-chats";
import type { StepSites } from "@/lib/messages/answer-steps/assign-sites";
import type { StepGroup } from "@/lib/messages/answer-steps/group-steps";
import { cn } from "@/lib/utils";

import { ChainRow } from "./chain-row";
import { StepMark } from "./step-mark";
import { StepRow } from "./step-row";

/** A run of equal steps folded into one row. */
export function StepGroupRow({
  group,
  sites,
  chats,
}: {
  group: StepGroup;
  chats: ReadonlyMap<string, StepChats>;
  sites: ReadonlyMap<string, StepSites>;
}) {
  const t = useTranslations("chat.answerSteps");
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <ChainRow mark={<StepMark step={group.steps[0]} />}>
      <button
        aria-expanded={isExpanded}
        className="-my-3 flex min-h-11 w-full cursor-pointer items-center gap-2 text-left text-ink-2 text-sm"
        onClick={() => setIsExpanded(!isExpanded)}
        type="button"
      >
        <span>{t(group.label.key, group.label.values)}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn("size-4 flex-none", isExpanded && "rotate-180")}
        />
      </button>
      {isExpanded && (
        <ol className="mt-4 flex flex-col">
          {group.steps.map((step) => (
            <StepRow
              chats={chats.get(step.key)}
              key={step.key}
              sites={sites.get(step.key)}
              step={step}
            />
          ))}
        </ol>
      )}
    </ChainRow>
  );
}
