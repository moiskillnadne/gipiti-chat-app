"use client";

import { toPlainText } from "@/components/integrations/to-plain-text";
import { Button } from "@/components/ui/button";
import {
  type AskUserInput,
  findPendingQuestions,
  getAskedQuestions,
} from "@/lib/chat/ask-user";
import { useTranslations } from "@/lib/i18n/translate";
import type { ChatMessage } from "@/lib/types";

import { useQuestionsState } from "./questions-context";
import { toStableKeys } from "./to-stable-keys";

type QuestionsRowProps = {
  part: ChatMessage["parts"][number];
  message: ChatMessage;
  isLoading: boolean;
};

const PreparingLine = () => {
  const t = useTranslations("chat.questions");

  return (
    <p className="text-[13px] text-ink-3" data-testid="questions-preparing">
      {t("preparing")}
    </p>
  );
};

const PastQuestions = ({ input }: { input: AskUserInput }) => {
  const t = useTranslations("chat.questions");
  const questionKeys = toStableKeys(input.questions.map((q) => q.question));

  return (
    <details
      className="text-[13px] text-ink-3 [overflow-wrap:anywhere]"
      data-testid="questions-past"
    >
      <summary className="w-fit cursor-pointer">
        {t("count", { count: input.questions.length })}
      </summary>
      <ol className="mt-2 flex flex-col gap-2">
        {input.questions.map(({ question, options }, index) => {
          const optionKeys = toStableKeys(options.map(({ label }) => label));

          return (
            <li key={questionKeys[index]}>
              <p className="text-ink-2">{toPlainText(question)}</p>
              <ul className="list-disc pl-5">
                {options.map(({ label }, optionIndex) => (
                  <li key={optionKeys[optionIndex]}>{toPlainText(label)}</li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </details>
  );
};

/** The trace of a question card in the transcript. */
export const QuestionsRow = ({
  part,
  message,
  isLoading,
}: QuestionsRowProps) => {
  const t = useTranslations("chat.questions");
  const { pendingMessageId, isCardShown, canOpen, open } = useQuestionsState();

  if (part.type !== "tool-askUser") {
    return null;
  }
  const isUnfinished =
    part.state === "input-streaming" || part.state === "input-available";
  const input = getAskedQuestions(part);
  if (isLoading && (isUnfinished || input)) {
    return <PreparingLine />;
  }
  if (!input) {
    return null;
  }
  if (pendingMessageId !== message.id) {
    return <PastQuestions input={input} />;
  }
  // One card holds the questions of every call: one row, after the last.
  const isLastAsked =
    message.parts.findLast((other) => getAskedQuestions(other)) === part;
  const pending = findPendingQuestions([message]);
  if (isCardShown || !isLastAsked || !pending) {
    return null;
  }

  return (
    <div
      className="flex w-fit max-w-full items-center gap-2.5 self-start rounded-pill border border-rule bg-card py-[5px] pr-1.5 pl-3.5 text-ink-2 text-sm"
      data-testid="questions-waiting"
    >
      <span>{t("waiting", { count: pending.input.questions.length })}</span>
      <Button
        aria-disabled={!canOpen}
        className="h-[30px] px-3 text-[13px] aria-disabled:cursor-not-allowed aria-disabled:opacity-40 [@media(hover:none)]:h-9"
        onClick={canOpen ? open : undefined}
        type="button"
      >
        {t("answer")}
      </Button>
    </div>
  );
};
