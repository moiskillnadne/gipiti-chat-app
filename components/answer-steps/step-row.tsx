"use client";

import { useTranslations } from "@/lib/i18n/translate";
import type { StepChats } from "@/lib/messages/answer-steps/assign-chats";
import type { StepSites } from "@/lib/messages/answer-steps/assign-sites";
import { getStepLabel } from "@/lib/messages/answer-steps/step-label";
import type { AnswerStep } from "@/lib/messages/answer-steps/types";
import { cn } from "@/lib/utils";

import { ChainRow } from "./chain-row";
import { StepChatList } from "./step-chat-list";
import { StepMark } from "./step-mark";
import { StepSiteList } from "./step-site-list";
import { ThoughtText } from "./thought-text";

export function StepRow({
  step,
  sites,
  chats,
}: {
  step: AnswerStep;
  chats: StepChats | undefined;
  sites: StepSites | undefined;
}) {
  const t = useTranslations("chat.answerSteps");
  const label = getStepLabel(step);
  const isActive = step.status === "active";

  // A thought that reasons at length is markdown; a title is plain text.
  const isLongThought = step.kind === "thought" && !step.isTitle;
  const text = step.kind === "thought" ? step.text : null;

  return (
    <ChainRow mark={<StepMark step={step} />}>
      {isLongThought ? (
        <ThoughtText text={step.text} />
      ) : (
        <p
          className={cn(
            "break-words text-ink-2 text-sm leading-5",
            step.status === "failed" && "text-danger-ink",
            step.status === "refused" && "text-warn-ink"
          )}
        >
          <span
            className={cn(isActive && "animate-steps-light")}
            // Each text is its own element, for page translators.
            key={label ? `${label.key}` : "thought"}
          >
            {label ? t(label.key, label.values) : text}
          </span>
        </p>
      )}
      {chats && <StepChatList found={chats} />}
      {sites && (
        <StepSiteList hasRepeatNote={step.kind === "search"} sites={sites} />
      )}
    </ChainRow>
  );
}
